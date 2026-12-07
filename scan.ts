import { Logger } from "@utils/Logger";
import { Constants, GuildStore, RestAPI, SnowflakeUtils, UserStore } from "@webpack/common";

import { addMessage, emptyStats, getScan, isCovered, mergeStats, RawMessage, saveScan, Scan, SearchCursor, updateTracking, yearStart } from "./stats";

export interface ScanProgress {
    found: number;
    expected: number;
    committed: number;
}

interface SearchTab {
    messages?: RawMessage[][];
    total_results?: number;
    cursor?: SearchCursor | null;
}

interface Page {
    messages: RawMessage[];
    total: number;
    cursor: SearchCursor | null;
}

interface Source {
    key: string;
    url: string;
}

type Listener = (progress: ScanProgress | null) => void;

const WORKERS = 4;
const PAGE_SIZE = 25;
const MAX_PAGES = 2000;
const CHECKPOINT_PAGES = 20;
const MIN_INTERVAL = 5 * 60_000;

const logger = new Logger("DiscordWrapped");
const listeners = new Set<Listener>();
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

let current: ScanProgress | null = null;
let running: Promise<void> | null = null;

function emit(progress: ScanProgress | null) {
    current = progress;
    listeners.forEach(listener => listener(progress));
}

export function subscribeScan(listener: Listener) {
    listeners.add(listener);
    listener(current);
    return () => {
        listeners.delete(listener);
    };
}

async function search(url: string, me: string, minId: string, cursor: SearchCursor | null): Promise<Page | null> {
    const body = {
        tabs: {
            messages: {
                sort_by: "timestamp",
                sort_order: "desc",
                limit: PAGE_SIZE,
                author_id: [me],
                min_id: minId,
                ...(cursor ? { cursor } : {})
            }
        },
        track_exact_total_hits: true
    };

    for (let attempt = 0; attempt < 15; attempt++) {
        try {
            const response = await RestAPI.post({ url, body });
            if (response.status === 202) {
                await sleep((response.body?.retry_after ?? 1) * 1000 + 250);
                continue;
            }
            const tab: SearchTab | undefined = response.body?.tabs?.messages;
            return {
                messages: (tab?.messages ?? []).flatMap(hit => hit[0] ? [hit[0]] : []),
                total: tab?.total_results ?? 0,
                cursor: tab?.cursor ?? null
            };
        } catch (e) {
            const error = e as { status?: number; body?: { retry_after?: number; }; };
            if (error.status !== 429) return null;
            await sleep((error.body?.retry_after ?? 1) * 1000 + 250);
        }
    }
    return null;
}

async function drain(
    url: string,
    me: string,
    minId: string,
    first: Page | null,
    limit: number | null,
    take: (messages: RawMessage[]) => void,
    checkpoint: (cursor: SearchCursor) => Promise<void>
) {
    let page = first;
    let received = 0;
    for (let i = 1; page && i <= MAX_PAGES; i++) {
        take(page.messages);
        received += page.messages.length;
        if (!page.messages.length || !page.cursor || (limit !== null && received >= limit)) return true;
        if (i % CHECKPOINT_PAGES === 0) await checkpoint(page.cursor);
        page = await search(url, me, minId, page.cursor);
    }
    return page !== null;
}

async function pool<T>(items: T[], task: (item: T) => Promise<void>) {
    const queue = [...items];
    const worker = async () => {
        for (let item = queue.shift(); item !== undefined; item = queue.shift()) await task(item);
    };
    await Promise.all(Array.from({ length: WORKERS }, worker));
}

async function run() {
    const previous = await getScan();
    if (previous && Date.now() - previous.scannedAt < MIN_INTERVAL) return;

    const me = UserStore.getCurrentUser().id;
    const yearMin = SnowflakeUtils.fromTimestamp(yearStart());
    const scan: Scan = {
        stats: mergeStats({ ...emptyStats(), ...previous?.stats }),
        lastIds: { ...previous?.lastIds },
        cursors: { ...previous?.cursors },
        counts: { ...previous?.counts },
        totals: { ...previous?.totals },
        scannedAt: previous?.scannedAt ?? 0
    };
    const snapshot = (): Scan => ({
        ...scan,
        lastIds: { ...scan.lastIds },
        cursors: { ...scan.cursors },
        counts: { ...scan.counts },
        totals: { ...scan.totals }
    });
    const sources: Source[] = [
        { key: "dms", url: Constants.Endpoints.SEARCH_TABS_DMS },
        ...GuildStore.getGuildIds().map(id => ({ key: id, url: Constants.Endpoints.SEARCH_TABS_GUILD(id) }))
    ];

    const progress: ScanProgress = { found: 0, expected: 0, committed: 0 };
    const report = () => emit({ ...progress });
    report();

    const firstPages = new Map<string, Page>();
    const remaining = (key: string) => scan.cursors[key] ? Math.max(0, (scan.totals[key] ?? 0) - (scan.counts[key] ?? 0)) : 0;
    await pool(sources, async source => {
        const page = await search(source.url, me, scan.lastIds[source.key] ?? yearMin, null);
        if (!page) return;
        firstPages.set(source.key, page);
        if (!scan.lastIds[source.key]) scan.totals[source.key] = page.total;
        progress.expected += page.total + remaining(source.key);
        report();
    });
    await saveScan(snapshot());
    progress.committed++;
    report();

    const size = (key: string) => (firstPages.get(key)?.total ?? 0) + remaining(key);
    const queue = sources.filter(source => firstPages.has(source.key)).sort((a, b) => size(b.key) - size(a.key));

    await pool(queue, async ({ key, url }) => {
        const first = firstPages.get(key);
        if (!first) return;

        let local = emptyStats();
        let found = 0;
        const seen = new Set<string>();
        const take = (messages: RawMessage[]) => {
            for (const message of messages) {
                if (seen.has(message.id)) continue;
                seen.add(message.id);
                if (addMessage(local, message)) found++;
            }
            progress.found = Math.min(progress.expected, progress.found + messages.length);
            report();
        };
        const flush = async () => {
            scan.stats = mergeStats(scan.stats, local);
            scan.counts[key] = (scan.counts[key] ?? 0) + found;
            local = emptyStats();
            found = 0;
            progress.committed++;
            await saveScan(snapshot());
            report();
        };

        const newest = first.messages.length ? first.messages[0].id : undefined;

        if (!scan.lastIds[key]) {
            const completed = await drain(url, me, yearMin, first, first.total, take, async cursor => {
                if (newest) scan.lastIds[key] = newest;
                scan.cursors[key] = cursor;
                await flush();
            });
            if (!completed) return;
            if (newest) scan.lastIds[key] = newest;
            delete scan.cursors[key];
            await flush();
            return;
        }

        const fresh = await drain(url, me, scan.lastIds[key], first, first.total, take, async () => { });
        if (!fresh) return;
        if (newest) scan.lastIds[key] = newest;
        await flush();

        const cursor = scan.cursors[key];
        if (!cursor) return;
        const resumed = await search(url, me, yearMin, cursor);
        const completed = await drain(url, me, yearMin, resumed, null, take, async next => {
            scan.cursors[key] = next;
            await flush();
        });
        if (!completed) return;
        delete scan.cursors[key];
        await flush();
    });

    scan.scannedAt = Date.now();
    await saveScan(snapshot());
    await updateTracking(t => {
        t.pending = t.pending.filter(message => !isCovered(scan.lastIds, message));
    });
}

export function refreshScan() {
    running ??= run()
        .catch(e => logger.error("History scan failed", e))
        .finally(() => {
            running = null;
            emit(null);
        });
    return running;
}

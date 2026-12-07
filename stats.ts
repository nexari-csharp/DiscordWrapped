import * as DataStore from "@api/DataStore";
import { User } from "@vencord/discord-types";
import { ChannelStore, EmojiStore, EmojiUtils, GuildMemberStore, GuildStore, IconUtils, RelationshipStore, UserAffinitiesStore, UserSettingsActionCreators, UserStore } from "@webpack/common";

export interface RawMessage {
    id: string;
    type: number;
    channel_id: string;
    guild_id?: string;
    content: string;
    timestamp: string;
    author: { id: string; };
    attachments?: unknown[];
    mentions?: unknown[];
    sticker_items?: unknown[];
    message_reference?: unknown;
}

export interface MessageStats {
    messages: number;
    chars: number;
    longest: number;
    hours: number[];
    weekdays: number[];
    months: number[];
    days: Record<string, number>;
    words: Record<string, number>;
    emojis: Record<string, number>;
    channels: Record<string, number>;
    laughs: number;
    questions: number;
    caps: number;
    links: number;
    attachments: number;
    stickers: number;
    replies: number;
    mentions: number;
}

export interface Tracking {
    since: number;
    pending: RawMessage[];
    voiceMs: number;
    voiceChannels: Record<string, number>;
}

export interface SearchCursor {
    timestamp: string;
    type: string;
}

export interface Scan {
    stats: MessageStats;
    lastIds: Record<string, string>;
    cursors: Record<string, SearchCursor>;
    counts: Record<string, number>;
    totals: Record<string, number>;
    scannedAt: number;
}

export interface RankedItem {
    name: string;
    image: string | null;
    count?: number;
    sub?: string;
    round?: boolean;
}

export interface Chip {
    label: string;
    image: string | null;
    count: number;
}

export interface WrappedData {
    year: number;
    user: User;
    since: number;
    scannedAt: number | null;
    stats: MessageStats;
    messageCount: number;
    dmMessages: number;
    voiceMs: number;
    topVoiceChannel: string | null;
    peakHour: number | null;
    bestDay: { date: string; count: number; } | null;
    favoriteWeekday: number | null;
    favoriteMonth: number | null;
    activeDays: number;
    streak: number;
    words: Chip[];
    emojis: Chip[];
    channels: RankedItem[];
    servers: RankedItem[];
    people: RankedItem[];
    friends: number;
    newFriends: number;
    serverCount: number;
    newServers: number;
    accountYears: number;
}

const currentYear = () => new Date().getFullYear();
const trackingKey = () => `DiscordWrapped_${currentYear()}`;
const scanKey = () => `DiscordWrapped_search_${currentYear()}`;

export const yearStart = () => new Date(currentYear(), 0, 1).getTime();

const STOPWORDS = new Set((
    "les des une est pas que qui quoi pour dans sur avec mais plus tout tous toute toutes bien fait faire fais comme " +
    "mon ton son mes tes ses moi toi lui elle elles nous vous ils leur leurs cette ces cet aux par car donc alors aussi " +
    "encore cela ceci oui non quand comment pourquoi avoir etre être suis sont était etait ont avait avais vais vas peut " +
    "peux dit rien ici deja déjà même meme sans très tres sera faut the and you for that this with are was not but have " +
    "what just all can your get its don dont http https www com"
).split(" "));

const WORD = /\p{L}[\p{L}\p{N}]*/gu;
const CUSTOM_EMOJI = /<(a?):(\w+):(\d+)>/g;
const UNICODE_EMOJI = /\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F)*(?:\u200D\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\uFE0F)*)*/gu;
const LAUGH_WORD = /^(?:m+d+r+|p+t+d+r+|x+d+|l+o+l+|(?:ha){2,}h?|(?:hi){2,}|lmao+|jpp+)$/;
const LAUGH_EMOJIS = new Set(["😂", "🤣", "💀", "😭"]);

const NUMBER_KEYS = ["messages", "chars", "laughs", "questions", "caps", "links", "attachments", "stickers", "replies", "mentions"] as const;
const ARRAY_KEYS = ["hours", "weekdays", "months"] as const;
const RECORD_KEYS = ["days", "words", "emojis", "channels"] as const;

const bump = (record: Record<string, number>, key: string, by = 1) => {
    record[key] = (record[key] ?? 0) + by;
};

const topEntries = (record: Record<string, number>, count: number) =>
    Object.entries(record).sort((a, b) => b[1] - a[1]).slice(0, count);

export const emptyStats = (): MessageStats => ({
    messages: 0,
    chars: 0,
    longest: 0,
    hours: new Array<number>(24).fill(0),
    weekdays: new Array<number>(7).fill(0),
    months: new Array<number>(12).fill(0),
    days: {},
    words: {},
    emojis: {},
    channels: {},
    laughs: 0,
    questions: 0,
    caps: 0,
    links: 0,
    attachments: 0,
    stickers: 0,
    replies: 0,
    mentions: 0
});

export function addMessage(stats: MessageStats, message: RawMessage) {
    if (message.type !== 0 && message.type !== 19) return false;

    const date = new Date(message.timestamp);
    const { content } = message;
    stats.messages++;
    stats.chars += content.length;
    stats.longest = Math.max(stats.longest, content.length);
    stats.hours[date.getHours()]++;
    stats.weekdays[date.getDay()]++;
    stats.months[date.getMonth()]++;
    bump(stats.days, date.toLocaleDateString("sv"));
    bump(stats.channels, message.channel_id);
    stats.attachments += message.attachments?.length ?? 0;
    stats.stickers += message.sticker_items?.length ?? 0;
    stats.mentions += message.mentions?.length ?? 0;
    if (message.message_reference) stats.replies++;
    if (/https?:\/\//.test(content)) stats.links++;
    if (content.includes("?")) stats.questions++;

    const letters = content.replace(/[^\p{L}]/gu, "");
    if (letters.length >= 5 && letters === letters.toUpperCase() && letters !== letters.toLowerCase()) stats.caps++;

    for (const [, animated, name, id] of content.matchAll(CUSTOM_EMOJI)) bump(stats.emojis, `${id}:${name}:${animated ? 1 : 0}`);

    const text = content.replace(CUSTOM_EMOJI, " ").replace(/https?:\/\/\S+|<[@#][!&]?\d+>/g, " ");
    let laughed = false;
    for (const [emoji] of text.matchAll(UNICODE_EMOJI)) {
        bump(stats.emojis, emoji);
        if (LAUGH_EMOJIS.has(emoji)) laughed = true;
    }
    for (const [word] of text.toLowerCase().matchAll(WORD)) {
        if (LAUGH_WORD.test(word)) laughed = true;
        if (word.length >= 3 && !STOPWORDS.has(word)) bump(stats.words, word);
    }
    if (laughed) stats.laughs++;

    return true;
}

export function mergeStats(...list: MessageStats[]) {
    const result = emptyStats();
    for (const stats of list) {
        for (const key of NUMBER_KEYS) result[key] += stats[key];
        for (const key of ARRAY_KEYS) stats[key].forEach((value, i) => { result[key][i] += value; });
        for (const key of RECORD_KEYS) for (const [k, v] of Object.entries(stats[key])) bump(result[key], k, v);
        result.longest = Math.max(result.longest, stats.longest);
    }
    return result;
}

function prune(record: Record<string, number>, keep: number) {
    const entries = Object.entries(record);
    return entries.length <= keep ? record : Object.fromEntries(topEntries(record, keep));
}

const normalizeStats = (stats?: Partial<MessageStats>): MessageStats => {
    const result = { ...emptyStats(), ...stats };
    return { ...result, words: prune(result.words, 3000), emojis: prune(result.emojis, 500) };
};

const normalizeTracking = (tracking?: Partial<Tracking>): Tracking => ({
    since: tracking?.since ?? Date.now(),
    pending: tracking?.pending ?? [],
    voiceMs: tracking?.voiceMs ?? 0,
    voiceChannels: tracking?.voiceChannels ?? {}
});

export function updateTracking(update: (tracking: Tracking) => void) {
    return DataStore.update<Tracking>(trackingKey(), stored => {
        const tracking = normalizeTracking(stored);
        update(tracking);
        return tracking;
    });
}

export const compareIds = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

const guildOf = (channelId: string) => ChannelStore.getChannel(channelId)?.guild_id ?? undefined;

export function isCovered(lastIds: Record<string, string>, message: RawMessage) {
    const last = lastIds[message.guild_id ?? guildOf(message.channel_id) ?? "dms"];
    return last != null && compareIds(message.id, last) <= 0;
}

export const trimMessage = (message: RawMessage): RawMessage => ({
    id: message.id,
    type: message.type,
    channel_id: message.channel_id,
    guild_id: message.guild_id ?? guildOf(message.channel_id),
    content: message.content,
    timestamp: message.timestamp,
    author: { id: message.author.id },
    attachments: (message.attachments ?? []).map(() => 0),
    mentions: (message.mentions ?? []).map(() => 0),
    sticker_items: (message.sticker_items ?? []).map(() => 0),
    message_reference: message.message_reference ? true : undefined
});

export const getTracking = async () => normalizeTracking(await DataStore.get<Tracking>(trackingKey()));

export const getScan = () => DataStore.get<Scan>(scanKey());

export const saveScan = (scan: Scan) => DataStore.set(scanKey(), { ...scan, stats: normalizeStats(scan.stats) });

export const formatNumber = (n: number) => n.toLocaleString("fr-FR");

export const formatDate = (date: string | number) =>
    new Date(typeof date === "string" ? `${date}T12:00` : date).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

export function formatVoice(ms: number) {
    const minutes = Math.round(ms / 60_000);
    return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

export const WEEKDAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
export const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const argmax = (values: number[]) => {
    const max = Math.max(...values);
    return max > 0 ? values.indexOf(max) : null;
};

function longestStreak(days: string[]) {
    const sorted = days.map(day => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000)).sort((a, b) => a - b);
    let best = 0;
    let current = 0;
    let previous = NaN;
    for (const day of sorted) {
        current = day === previous + 1 ? current + 1 : 1;
        best = Math.max(best, current);
        previous = day;
    }
    return best;
}

function unicodeEmojiURL(emoji: string) {
    try {
        return EmojiUtils.getURL(emoji) || null;
    } catch {
        return null;
    }
}

function emojiChip(key: string, count: number): Chip {
    const [id, name, animated] = key.split(":");
    if (id && name) return { label: `:${name}:`, image: IconUtils.getEmojiURL({ id, animated: animated === "1", size: 48 }), count };
    return { label: key, image: unicodeEmojiURL(key), count };
}

function frecencyEmojis(): Chip[] {
    const frecency = EmojiStore.emojiFrecencyWithoutFetchingLatest;
    return Object.entries(frecency.usageHistory)
        .sort((a, b) => b[1].totalUses - a[1].totalUses)
        .flatMap(([key, { totalUses }]): Chip[] => {
            const emoji = frecency.lookupKey(key);
            if (!emoji) return [];
            return emoji.type === 1
                ? [{ label: `:${emoji.name}:`, image: IconUtils.getEmojiURL({ id: emoji.id, animated: emoji.animated, size: 48 }), count: totalUses }]
                : [{ label: emoji.surrogates, image: unicodeEmojiURL(emoji.surrogates), count: totalUses }];
        })
        .slice(0, 12);
}

function channelItem(id: string, count: number): RankedItem[] {
    const channel = ChannelStore.getChannel(id);
    if (!channel) return [];

    if (channel.isDM()) {
        const other = UserStore.getUser(channel.getRecipientId() ?? "");
        return other ? [{ name: other.globalName ?? other.username, image: other.getAvatarURL(void 0, 128, false), count, sub: "Message privé", round: true }] : [];
    }

    if (channel.isGroupDM()) {
        const names = channel.recipients.map(userId => UserStore.getUser(userId)?.username).filter(Boolean).join(", ");
        const image = channel.icon ? IconUtils.getChannelIconURL({ id: channel.id, icon: channel.icon, size: 128 }) ?? null : null;
        return [{ name: channel.name || names || "Groupe privé", image, count, sub: "Groupe privé", round: true }];
    }

    const guild = GuildStore.getGuild(channel.guild_id);
    const image = guild?.icon ? IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 128, canAnimate: false }) ?? null : null;
    return [{ name: `#${channel.name}`, image, count, sub: guild?.name }];
}

export async function getWrappedData(liveVoiceMs: number): Promise<WrappedData> {
    const start = yearStart();
    const user = UserStore.getCurrentUser();
    const [tracking, scan] = await Promise.all([getTracking(), getScan()]);
    const stats = mergeStats(normalizeStats(scan?.stats));
    for (const message of tracking.pending)
        if (!isCovered(scan?.lastIds ?? {}, message)) addMessage(stats, message);

    const [bestDay] = topEntries(stats.days, 1);
    const [topVoice] = topEntries(tracking.voiceChannels, 1);

    const messageEmojis = topEntries(stats.emojis, 12).map(([key, count]) => emojiChip(key, count));

    const visits: Record<string, { totalUses: number; }> = UserSettingsActionCreators.FrecencyUserSettingsActionCreators.getCurrentValue().guildAndChannelFrecency.guildAndChannels;

    const guildCounts = Object.entries(scan?.counts ?? {}).filter(([id, count]) => id !== "dms" && count > 0);
    const servers = (guildCounts.length ? guildCounts : Object.entries(visits).map(([id, { totalUses }]): [string, number] => [id, totalUses]))
        .flatMap(([id, count]): RankedItem[] => {
            const guild = GuildStore.getGuild(id);
            if (!guild) return [];
            const image = guild.icon ? IconUtils.getGuildIconURL({ id, icon: guild.icon, size: 128, canAnimate: false }) ?? null : null;
            return [{ name: guild.name, image, count }];
        })
        .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
        .slice(0, 5);

    const affinities = UserAffinitiesStore.getUserAffinities().map(a => ({
        id: a.otherUserId,
        score: a.dmProbability + a.vcProbability + a.serverMessageProbability + a.communicationProbability
    }));
    const contacts = affinities.length ? affinities : Object.entries(visits).flatMap(([id, { totalUses }]) => {
        const channel = ChannelStore.getChannel(id);
        const recipient = channel?.isDM() ? channel.getRecipientId() : undefined;
        return recipient ? [{ id: recipient, score: totalUses }] : [];
    });
    const people = contacts
        .sort((a, b) => b.score - a.score)
        .flatMap(({ id }): RankedItem[] => {
            const other = UserStore.getUser(id);
            return other && !other.bot ? [{ name: other.globalName ?? other.username, image: other.getAvatarURL(void 0, 128, false), round: true }] : [];
        })
        .slice(0, 5);

    const friendIds = RelationshipStore.getFriendIDs();
    const guildIds = GuildStore.getGuildIds();

    return {
        year: currentYear(),
        user,
        since: tracking.since,
        scannedAt: scan?.scannedAt ?? null,
        stats,
        messageCount: Math.max(stats.messages, Object.values(scan?.totals ?? {}).reduce((sum, n) => sum + n, 0)),
        dmMessages: Math.max(scan?.counts.dms ?? 0, scan?.totals.dms ?? 0),
        voiceMs: tracking.voiceMs + liveVoiceMs,
        topVoiceChannel: topVoice ? ChannelStore.getChannel(topVoice[0])?.name || "un appel privé" : null,
        peakHour: argmax(stats.hours),
        bestDay: bestDay ? { date: bestDay[0], count: bestDay[1] } : null,
        favoriteWeekday: argmax(stats.weekdays),
        favoriteMonth: argmax(stats.months),
        activeDays: Object.keys(stats.days).length,
        streak: longestStreak(Object.keys(stats.days)),
        words: topEntries(stats.words, 20).map(([label, count]) => ({ label, image: null, count })),
        emojis: messageEmojis.length ? messageEmojis : frecencyEmojis(),
        channels: topEntries(stats.channels, 12).flatMap(([id, count]) => channelItem(id, count)).slice(0, 5),
        servers,
        people,
        friends: friendIds.length,
        newFriends: friendIds.filter(id => Date.parse(RelationshipStore.getSince(id)) >= start).length,
        serverCount: guildIds.length,
        newServers: guildIds.filter(id => {
            const joinedAt = GuildMemberStore.getMember(id, user.id)?.joinedAt;
            return joinedAt != null && Date.parse(joinedAt) >= start;
        }).length,
        accountYears: Math.floor((Date.now() - user.createdAt.getTime()) / 31_557_600_000)
    };
}

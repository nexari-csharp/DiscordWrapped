import { Button } from "@components/Button";
import { classNameFactory } from "@utils/css";
import { Logger } from "@utils/Logger";
import { saveFile } from "@utils/web";
import { RenderModalProps } from "@vencord/discord-types";
import { lodash, Modal, React, showToast, useEffect, useState } from "@webpack/common";

import { drawCard } from "./card";
import { ScanProgress, subscribeScan } from "./scan";
import { Chip, formatDate, formatNumber, formatVoice, MONTHS, RankedItem, WEEKDAYS, WrappedData } from "./stats";

const cl = classNameFactory("vc-wrapped-");
const logger = new Logger("DiscordWrapped");

interface Card {
    blob: Blob;
    url: string;
}

interface SlideContext {
    card: Card | null;
    progress: ScanProgress | null;
}

type Slide = (data: WrappedData, context: SlideContext) => React.ReactNode;

function Ranking({ items }: { items: RankedItem[]; }) {
    if (!items.length) return <div className={cl("sub")}>Pas encore assez de données.</div>;

    return (
        <ol className={cl("ranking")}>
            {items.map((item, i) => (
                <li key={`${i}-${item.name}`} className={cl("rank")}>
                    <span className={cl("rank-number")}>{i + 1}</span>
                    {item.image
                        ? <img className={cl("rank-image", { round: item.round })} src={item.image} alt="" />
                        : <span className={cl("rank-image", "rank-placeholder", { round: item.round })}>{item.name[0]}</span>}
                    <span className={cl("rank-text")}>
                        <span className={cl("rank-name")}>{item.name}</span>
                        {item.sub ? <span className={cl("rank-sub")}>{item.sub}</span> : null}
                    </span>
                    {item.count != null ? <span className={cl("rank-count")}>{formatNumber(item.count)}</span> : null}
                </li>
            ))}
        </ol>
    );
}

function Chips({ chips, highlight = 0 }: { chips: Chip[]; highlight?: number; }) {
    return (
        <div className={cl("chips")}>
            {chips.map((chip, i) => (
                <span key={chip.label} className={cl("chip", { "chip-top": i < highlight })}>
                    {chip.image
                        ? <img className={cl("chip-emoji")} src={chip.image} alt={chip.label} />
                        : <span>{chip.label}</span>}
                    <span className={cl("chip-count")}>{formatNumber(chip.count)}</span>
                </span>
            ))}
        </div>
    );
}

function HourChart({ hours }: { hours: number[]; }) {
    const max = Math.max(1, ...hours);

    return (
        <div className={cl("chart")}>
            <div className={cl("hours")}>
                {hours.map((value, hour) => (
                    <span
                        key={hour}
                        className={cl("hour", { peak: value === max })}
                        style={{ height: `${Math.max(4, value / max * 100)}%` }}
                        title={`${hour} h : ${formatNumber(value)} messages`}
                    />
                ))}
            </div>
            <div className={cl("chart-labels")}>
                <span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span>
            </div>
        </div>
    );
}

function StatGrid({ items, compact }: { items: [number | string, string][]; compact?: boolean; }) {
    return (
        <div className={cl("grid", { compact })}>
            {items.map(([value, label]) => (
                <div key={label} className={cl("stat")}>
                    <strong>{typeof value === "number" ? formatNumber(value) : value}</strong>
                    {label}
                </div>
            ))}
        </div>
    );
}

function ScanStatus({ data, progress }: { data: WrappedData; progress: ScanProgress | null; }) {
    if (progress) return (
        <div className={cl("scan")}>
            <div className={cl("scan-bar")}>
                <span style={{ width: `${progress.expected ? Math.min(100, progress.found / progress.expected * 100) : 0}%` }} />
            </div>
            <div className={cl("note")}>
                {progress.expected ? `Analyse de tes messages : ${formatNumber(progress.found)} / ${formatNumber(progress.expected)}` : "Recherche de tes messages…"}
            </div>
        </div>
    );

    if (!data.scannedAt) return null;
    const time = new Date(data.scannedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    return <div className={cl("note")}>Stats à jour · {formatDate(data.scannedAt)} à {time}</div>;
}

function CardActions({ card, year }: { card: Card; year: number; }) {
    const copy = () => navigator.clipboard.write([new ClipboardItem({ "image/png": card.blob })]).then(
        () => showToast({ text: "Image copiée, colle-la où tu veux.", variant: "success" }),
        () => showToast({ text: "Impossible de copier l'image.", variant: "critical" })
    );

    return (
        <div className={cl("actions")} onClick={e => e.stopPropagation()}>
            <Button onClick={() => saveFile(new File([card.blob], `discord-wrapped-${year}.png`, { type: "image/png" }))}>Enregistrer</Button>
            <Button variant="secondary" onClick={copy}>Copier</Button>
        </div>
    );
}

function profile(hour: number | null) {
    if (hour === null) return "Mystérieux 🤫";
    if (hour < 5) return "Oiseau de nuit 🦉";
    if (hour < 11) return "Lève-tôt ☀️";
    if (hour < 18) return "Team aprèm 😎";
    return "Créature du soir 🌙";
}

const empty = (kicker: string) => <>
    <div className={cl("kicker")}>{kicker}</div>
    <div className={cl("big")}>Pas encore de données</div>
    <div className={cl("sub")}>Tes stats arrivent, reviens dans quelques secondes.</div>
</>;

const SLIDES: Slide[] = [
    (data, { progress }) => <>
        <img className={cl("avatar")} src={data.user.getAvatarURL(void 0, 256, true)} alt="" />
        <div className={cl("kicker")}>Discord Wrapped</div>
        <div className={cl("huge")}>{data.year}</div>
        <div className={cl("sub")}>Ton année sur Discord, {data.user.globalName ?? data.user.username}.</div>
        <ScanStatus data={data} progress={progress} />
        <div className={cl("note")}>Clique ou utilise les flèches pour avancer</div>
    </>,
    ({ stats, messageCount, dmMessages, peakHour, bestDay, scannedAt, since }) => messageCount
        ? <>
            <div className={cl("kicker")}>Tu as envoyé</div>
            <div className={cl("huge")}>{formatNumber(messageCount)}</div>
            <div className={cl("sub")}>messages, soit {formatNumber(stats.chars)} caractères</div>
            {dmMessages ? <div className={cl("pill")}>Dont {formatNumber(dmMessages)} en MP</div> : null}
            {peakHour !== null ? <div className={cl("pill")}>Heure de pointe : {peakHour} h</div> : null}
            {bestDay ? <div className={cl("pill")}>Jour record : {formatDate(bestDay.date)}, {formatNumber(bestDay.count)} messages</div> : null}
            <div className={cl("note")}>{scannedAt ? "Depuis le 1er janvier, MP et serveurs" : `Compté depuis le ${formatDate(since)}`}</div>
        </>
        : empty("Tes messages"),
    ({ stats, peakHour, favoriteWeekday, favoriteMonth, activeDays, streak }) => stats.messages
        ? <>
            <div className={cl("kicker")}>Ton rythme</div>
            <div className={cl("big")}>{profile(peakHour)}</div>
            <HourChart hours={stats.hours} />
            <div className={cl("pills")}>
                {favoriteWeekday !== null ? <div className={cl("pill")}>Jour préféré : le {WEEKDAYS[favoriteWeekday]}</div> : null}
                {favoriteMonth !== null ? <div className={cl("pill")}>Mois le plus bavard : {MONTHS[favoriteMonth]}</div> : null}
                <div className={cl("pill")}>{formatNumber(activeDays)} jours actifs</div>
                <div className={cl("pill")}>Record : {formatNumber(streak)} jours d'affilée</div>
            </div>
        </>
        : empty("Ton rythme"),
    ({ words, emojis }) => <>
        <div className={cl("kicker")}>Mots signatures & Emojis favoris</div>
        {words.length ? <Chips chips={words} highlight={3} /> : <div className={cl("sub")}>Tes mots arrivent, reviens dans quelques secondes.</div>}
        {emojis.length ? <Chips chips={emojis} /> : null}
    </>,
    ({ stats }) => stats.messages
        ? <>
            <div className={cl("kicker")}>Ton style</div>
            <StatGrid
                compact
                items={[
                    [stats.laughs, "fous rires 😂"],
                    [stats.questions, "questions posées"],
                    [stats.caps, "messages en MAJUSCULES"],
                    [stats.links, "liens partagés"],
                    [stats.attachments, "fichiers et images"],
                    [stats.replies, "réponses"],
                    [stats.mentions, "pings envoyés"],
                    [Math.round(stats.chars / stats.messages), "caractères par message"]
                ]}
            />
            <div className={cl("pill")}>Ton pavé record : {formatNumber(stats.longest)} caractères</div>
        </>
        : empty("Ton style"),
    ({ voiceMs, topVoiceChannel, since }) => <>
        <div className={cl("kicker")}>Tu as passé</div>
        <div className={cl("huge")}>{formatVoice(voiceMs)}</div>
        <div className={cl("sub")}>en vocal</div>
        {topVoiceChannel ? <div className={cl("pill")}>Surtout dans {topVoiceChannel}</div> : null}
        <div className={cl("note")}>Compté depuis le {formatDate(since)}</div>
    </>,
    ({ channels }) => <>
        <div className={cl("kicker")}>Tes salons et MP préférés</div>
        <Ranking items={channels} />
    </>,
    ({ servers }) => <>
        <div className={cl("kicker")}>Tes serveurs les plus bavards</div>
        <Ranking items={servers} />
    </>,
    ({ people }) => <>
        <div className={cl("kicker")}>Ceux avec qui tu parles le plus</div>
        <Ranking items={people} />
    </>,
    ({ friends, newFriends, serverCount, newServers, accountYears }) => <>
        <div className={cl("kicker")}>Ton Discord en chiffres</div>
        <StatGrid
            items={[
                [friends, "amis"],
                [`+${formatNumber(newFriends)}`, "amis cette année"],
                [serverCount, "serveurs"],
                [`+${formatNumber(newServers)}`, "rejoints cette année"]
            ]}
        />
        <div className={cl("pill")}>Sur Discord depuis {accountYears < 1 ? "moins d'un an" : `${accountYears} an${accountYears > 1 ? "s" : ""}`}</div>
    </>,
    ({ year }, { card }) => <>
        <div className={cl("kicker")}>Ta carte Wrapped</div>
        {card
            ? <>
                <img className={cl("card")} src={card.url} alt="" />
                <CardActions card={card} year={year} />
            </>
            : <div className={cl("sub")}>Préparation de ta carte…</div>}
    </>
];

export function WrappedModal({ modalProps, initialData, load }: { modalProps: RenderModalProps; initialData: WrappedData; load(): Promise<WrappedData>; }) {
    const [data, setData] = useState(initialData);
    const [index, setIndex] = useState(0);
    const [card, setCard] = useState<Card | null>(null);
    const [progress, setProgress] = useState<ScanProgress | null>(null);
    const scanning = React.useRef(false);
    const committed = React.useRef(0);

    const go = (delta: number) => setIndex(i => lodash.clamp(i + delta, 0, SLIDES.length - 1));

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "ArrowRight") go(1);
            else if (e.key === "ArrowLeft") go(-1);
        }
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, []);

    useEffect(() => {
        let url: string | undefined;
        let cancelled = false;
        setCard(null);
        drawCard(data).then(
            blob => {
                if (cancelled) return;
                url = URL.createObjectURL(blob);
                setCard({ blob, url });
            },
            e => logger.error("Failed to draw the card", e)
        );
        return () => {
            cancelled = true;
            if (url) URL.revokeObjectURL(url);
        };
    }, [data]);

    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const reload = () => {
            clearTimeout(timer);
            timer = setTimeout(() => load().then(setData, e => logger.error("Failed to reload the stats", e)), 800);
        };
        const unsubscribe = subscribeScan(next => {
            setProgress(next);
            if (next ? next.committed !== committed.current : scanning.current) reload();
            committed.current = next?.committed ?? 0;
            scanning.current = next !== null;
        });
        return () => {
            clearTimeout(timer);
            unsubscribe();
        };
    }, []);

    const context: SlideContext = { card, progress };

    return (
        <Modal {...modalProps} size="sm" title={`Discord Wrapped ${data.year}`}>
            <div
                className={cl("story", `bg${index}`)}
                onClick={e => go(e.clientX - e.currentTarget.getBoundingClientRect().left < e.currentTarget.clientWidth / 3 ? -1 : 1)}
            >
                <div className={cl("progress")}>
                    {SLIDES.map((_, i) => <span key={i} className={cl("bar", { done: i < index, active: i === index })} />)}
                </div>
                <div key={index} className={cl("slide")}>
                    {SLIDES[index](data, context)}
                </div>
            </div>
        </Modal>
    );
}

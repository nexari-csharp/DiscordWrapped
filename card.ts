import { Chip, formatNumber, formatVoice, WrappedData } from "./stats";

const W = 1080;
const H = 1650;
const FONT = "\"gg sans\", \"Noto Sans\", sans-serif";

function loadImage(url: string | null): Promise<HTMLImageElement | null> {
    if (!url) return Promise.resolve(null);
    return new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
    });
}

function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let cut = text;
    while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
    return `${cut}…`;
}

function circle(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, x: number, y: number, size: number) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = "rgb(255 255 255 / 25%)";
    ctx.fill();
    ctx.clip();
    if (img) ctx.drawImage(img, x, y, size, size);
    ctx.restore();
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, weight = 700, alpha = 1) {
    ctx.globalAlpha = alpha;
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillText(value, x, y);
    ctx.globalAlpha = 1;
}

function chips(ctx: CanvasRenderingContext2D, list: Chip[], left: number, top: number, width: number, maxRows: number) {
    let x = left;
    let row = 0;
    for (const [i, chip] of list.entries()) {
        ctx.font = `700 32px ${FONT}`;
        const labelWidth = ctx.measureText(chip.label).width;
        const count = formatNumber(chip.count);
        ctx.font = `600 26px ${FONT}`;
        const chipWidth = labelWidth + ctx.measureText(count).width + 60;
        if (x + chipWidth > left + width) {
            row++;
            x = left;
        }
        if (row >= maxRows) break;

        const y = top + row * 80;
        ctx.fillStyle = i < 3 ? "rgb(255 255 255 / 30%)" : "rgb(0 0 0 / 18%)";
        ctx.beginPath();
        ctx.roundRect(x, y, chipWidth, 64, 32);
        ctx.fill();
        ctx.fillStyle = "#fff";
        text(ctx, chip.label, x + 24, y + 43, 32, 700);
        text(ctx, count, x + 36 + labelWidth, y + 42, 26, 600, 0.75);
        x += chipWidth + 14;
    }
}

export async function drawCard(data: WrappedData): Promise<Blob> {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");

    await document.fonts.load(`800 40px ${FONT}`);
    const [avatar, emojis, people] = await Promise.all([
        loadImage(data.user.getAvatarURL(void 0, 256, false)),
        Promise.all(data.emojis.slice(0, 5).map(e => loadImage(e.image))),
        Promise.all(data.people.slice(0, 3).map(p => loadImage(p.image)))
    ]);

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#5865f2");
    bg.addColorStop(0.55, "#eb459e");
    bg.addColorStop(1, "#fee75c");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#fff";
    ctx.globalAlpha = 0.12;
    for (const [x, y, r] of [[930, 140, 280], [100, 1500, 330], [1000, 1150, 150]]) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.globalAlpha = 1;

    circle(ctx, avatar, 80, 80, 170);
    ctx.font = `800 64px ${FONT}`;
    text(ctx, fit(ctx, data.user.globalName ?? data.user.username, 720), 290, 170, 64, 800);
    text(ctx, `DISCORD WRAPPED ${data.year}`, 290, 225, 34, 700, 0.85);

    const stats: [string, string][] = [
        [formatNumber(data.messageCount), "messages envoyés"],
        [formatVoice(data.voiceMs), "en vocal"],
        [formatNumber(data.friends), `amis (+${formatNumber(data.newFriends)})`],
        [formatNumber(data.serverCount), `serveurs (+${formatNumber(data.newServers)})`]
    ];
    stats.forEach(([value, label], i) => {
        const x = 80 + (i % 2) * 470;
        const y = 320 + Math.floor(i / 2) * 210;
        ctx.fillStyle = "rgb(0 0 0 / 18%)";
        ctx.beginPath();
        ctx.roundRect(x, y, 450, 190, 32);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.font = `800 70px ${FONT}`;
        text(ctx, fit(ctx, value, 400), x + 32, y + 100, 70, 800);
        text(ctx, label, x + 32, y + 150, 30, 600, 0.85);
    });

    text(ctx, "Mots signatures", 80, 800, 38, 800);
    if (data.words.length) chips(ctx, data.words, 80, 830, 920, 3);
    else text(ctx, "Tes mots arrivent bientôt", 80, 880, 30, 600, 0.8);

    text(ctx, "Emojis favoris", 80, 1130, 38, 800);
    emojis.forEach((img, i) => {
        const x = 80 + i * 190;
        const emoji = data.emojis[i];
        if (img) ctx.drawImage(img, x, 1160, 110, 110);
        else text(ctx, emoji.label, x, 1250, 90, 400);
        text(ctx, `${formatNumber(emoji.count)}×`, x + 10, 1310, 30, 700, 0.9);
    });

    text(ctx, "Top serveurs", 80, 1390, 38, 800);
    data.servers.slice(0, 3).forEach((server, i) => {
        ctx.font = `600 32px ${FONT}`;
        text(ctx, `${i + 1}. ${fit(ctx, server.name, 400)}`, 80, 1445 + i * 50, 32, 600);
    });

    text(ctx, "Top potes", 580, 1390, 38, 800);
    people.forEach((img, i) => {
        const y = 1412 + i * 62;
        circle(ctx, img, 580, y, 56);
        ctx.font = `600 30px ${FONT}`;
        text(ctx, fit(ctx, data.people[i].name, 340), 652, y + 39, 30, 600);
    });

    ctx.textAlign = "center";
    text(ctx, "Equicord · Discord Wrapped", W / 2, 1625, 26, 600, 0.75);

    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Failed to export the card")), "image/png"));
}

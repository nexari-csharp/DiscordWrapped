import "./style.css";

import { ApplicationCommandInputType } from "@api/Commands";
import { Devs } from "@utils/constants";
import { openModal } from "@utils/modal";
import definePlugin from "@utils/types";
import { VoiceState } from "@vencord/discord-types";
import { AuthenticationStore, UserSettingsActionCreators, UserStore } from "@webpack/common";

import { refreshScan } from "./scan";
import { getWrappedData, RawMessage, trimMessage, updateTracking } from "./stats";
import { WrappedModal } from "./WrappedModal";

let voiceStart: number | null = null;
let voiceChannel: string | null = null;
let scanTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => void refreshScan(), 15_000);
}

function endVoice() {
    if (voiceStart === null || voiceChannel === null) return;
    const elapsed = Date.now() - voiceStart;
    const channelId = voiceChannel;
    voiceStart = voiceChannel = null;
    void updateTracking(t => {
        t.voiceMs += elapsed;
        t.voiceChannels[channelId] = (t.voiceChannels[channelId] ?? 0) + elapsed;
    });
}

async function openWrapped() {
    await UserSettingsActionCreators.FrecencyUserSettingsActionCreators.loadIfNecessary();
    const load = () => getWrappedData(voiceStart === null ? 0 : Date.now() - voiceStart);
    const data = await load();
    openModal(props => <WrappedModal modalProps={props} initialData={data} load={load} />);
    void refreshScan();
}

export default definePlugin({
    name: "DiscordWrapped",
    description: "Ton récap Discord de l'année en slides animées, avec une carte à partager.",
    authors: [{ name: "Firex", id:0n }],
    enabledByDefault: true,

    start() {
        void updateTracking(() => { });
        if (UserStore.getCurrentUser()) scheduleScan();
    },

    stop() {
        clearTimeout(scanTimer);
        endVoice();
    },

    flux: {
        CONNECTION_OPEN() {
            scheduleScan();
        },

        MESSAGE_CREATE({ message, optimistic }: { message: RawMessage; optimistic: boolean; }) {
            if (optimistic || message.author.id !== UserStore.getCurrentUser().id) return;
            if (message.type !== 0 && message.type !== 19) return;
            void updateTracking(t => {
                t.pending.push(trimMessage(message));
                if (t.pending.length > 5000) t.pending.splice(0, t.pending.length - 5000);
            });
        },

        VOICE_STATE_UPDATES({ voiceStates }: { voiceStates: VoiceState[]; }) {
            for (const state of voiceStates) {
                if (state.userId !== UserStore.getCurrentUser().id || state.sessionId !== AuthenticationStore.getSessionId()) continue;
                if (state.channelId === voiceChannel) continue;
                endVoice();
                if (state.channelId) {
                    voiceStart = Date.now();
                    voiceChannel = state.channelId;
                }
            }
        }
    },

    commands: [
        {
            name: "wrapped",
            description: "Ouvre ton Discord Wrapped.",
            inputType: ApplicationCommandInputType.BUILT_IN,
            execute: () => void openWrapped()
        }
    ],

    toolboxActions: {
        "Discord Wrapped": () => void openWrapped()
    }
});

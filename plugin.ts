import { plugin } from "@earendil-works/pi-roam/v1";
export const dictation = plugin("local.roam-voice");
export const route = dictation.route("transcribe");
export const seconds = 120;
export const speechRoute = dictation.route("speak");
export const vadRoute = dictation.route("speech-check");

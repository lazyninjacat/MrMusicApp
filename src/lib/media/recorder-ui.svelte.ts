// Opens the app-wide recorder sheet from anywhere (chart, session, Takes).
export const recorderUI = $state<{ open: boolean; pieceId?: string }>({ open: false });

export function openRecorder(opts: { pieceId?: string } = {}) {
  recorderUI.pieceId = opts.pieceId;
  recorderUI.open = true;
}

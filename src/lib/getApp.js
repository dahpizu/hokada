// Opens the "Get HOKADA" sheet (GetAppSheet) from any screen, with a line
// saying why the app helps right now.
export const GET_APP_EVENT = "hokada:get-app";

export function openGetApp(reason = "") {
  window.dispatchEvent(new CustomEvent(GET_APP_EVENT, { detail: { reason } }));
}

/** Apart from theme.ts, which is client code: the root layout, a server component, needs the script as text. */
export const THEME_KEY = "platform-registry-theme";

/** Runs in <head> before the first paint, so a saved theme never flashes the other one. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

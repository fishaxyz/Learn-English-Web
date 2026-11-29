/** Where the chosen theme is kept (per browser), and the themes besides the default. */
export const THEME_KEY = "learn-english-web:theme";
export const OTHER_THEMES = ["planner"] as const;

/** Runs in <head> before the page paints: applies the saved theme, so there's no flash of the default one. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem(${JSON.stringify(THEME_KEY)});if(${JSON.stringify(
  OTHER_THEMES
)}.indexOf(t)>=0)document.documentElement.dataset.theme=t}catch(e){}`;

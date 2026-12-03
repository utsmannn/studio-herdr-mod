import { theme, settings, home, exec, readTextFile, writeTextFile, checking } from "herdr";

// Writes the shown theme's colors to ~/.cache/studio-theme/colors.json so
// programs in the terminals can follow it. The Studio colorscheme for Neovim
// (nvim/studio-theme in the studio-herdr-mod repo) watches that file and
// recolors open editors when the theme picker changes the theme.
// Only this computer: writeTextFile has no `on`, so remote machines keep their own colors.
export class ThemeExport {
  constructor() {
    this.last = null;
    this.busy = false;
  }

  tick(cx) {
    if (checking() || this.busy) return;
    const text = JSON.stringify({ version: 1, dark: Boolean(settings()?.dark), colors: theme() }, null, 2) + "\n";
    if (text === this.last) return;
    this.busy = true;
    cx.spawn(async () => {
      try {
        const dir = `${home()}/.cache/studio-theme`, path = `${dir}/colors.json`;
        await exec("mkdir", ["-p", dir]);
        const current = await readTextFile(path);
        if (current !== text) await writeTextFile(path, text, current);
        this.last = text;
      } catch {
        // Stale snapshot or a write error: try again on the next tick.
      } finally {
        this.busy = false;
      }
    });
  }
}

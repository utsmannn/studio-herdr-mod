# Studio — layout Herdr app

Layout untuk [Herdr app](https://herdr.dev) bergaya IDE JetBrains (New UI): toolbar di atas, strip tool window kiri–kanan, Spaces di kiri, Agents/Changes/Tail di kanan, Git di bawah, dan status bar. Editornya Neovim: satu per space, dibuka dari tab bar, Find, panel Changes, dan Tail. Semua warna ngikut tema yang dipilih; tema bawaannya Dracula.

Dites di Herdr app 0.1.18 (macOS).

## Isi

| Bagian | Mod | Fungsi |
|---|---|---|
| Toolbar | `studio-toolbar` | Pemilih space, branch aktif, chip kuota + email per agent yang kelihatan di layar (jam reset ala status line), New agent, Search, Settings |
| Strip tool window | `studio-rail` | Tombol ikon kiri/kanan buat buka-tutup drawer; agent yang di-pin nongol di strip kiri di bawah Spaces (ikon + label + titik status, klik = fokus, klik kanan = unpin); pin cuma di mesin ini (shared state `studio.pins`, `pins.js`), gak ikut ke client Herdr lain kayak `terminal.pin` bawaan Herdr; ikon bersama ada di `mods/studio-rail/icons/` |
| Tab | `studio-tabs` | Tab datar ala JetBrains, garis bawah accent di tab aktif; tombol Neovim di sebelah `+`; klik kanan tab → Send to pane / Open Neovim (menu dari `studio-menu`); juga yang ngurus permintaan buka Neovim dari mod lain |
| Spaces | `studio-spaces` | Space per mesin, bisa dibuka ke tab-tabnya; klik header mesin buat lipat/buka semua space-nya (diinget; header yang kelipat tetap nunjukin jumlah space yang sibuk dan ke-highlight kalau space yang tampil ada di dalamnya); klik kanan baris tab = menu: Pin/Unpin ke strip kiri (kalau ada agent-nya; yang di-pin ada ikon pin) dan address Herdr-nya (`t2m`, `katrina/t1`), klik = ke-copy buat dikasih ke agent lain |
| Agents | `studio-agents` | Daftar agent compact (status, judul), tombol pin waktu baris di-hover buat mindahin agent ke strip kiri, klik kanan = menu Pin + copy address Herdr-nya (`t2m`), kolom tanya dengan ikon agent buat mulai agent baru |
| Changes | `studio-changes` | Kolom Changes ala Git tool window di drawer kanan: branch, jumlah file + total +/−, tree folder (folder satu-anak digabung) atau list, warna status + +/− per file, kotak commit (`git add -A` + commit). Klik file = buka di Neovim di baris pertama yang berubah; diff side-by-side dan Log tetap di Git bawah. Refresh tiap 4 detik cuma waktu panelnya tampil |
| Find | `studio-find` | Dialog cari ala IntelliJ dengan dua mode: file (fuzzy di path, nama file paling dihitung) dan teks di file (`rg`, smart case). `Tab` ganti mode, `Enter` buka di Neovim |
| Tail | `studio-tail` | Log live dari agent yang kerja di background (`studio-tail add/run`): warna ANSI, tanda ERROR/WARN, filter, wrap, follow ujung, Stop. Ikut agent/workspace yang fokus (termasuk agent di mesin lain); agent tanpa log → drawer balik ke Agents; Open in Neovim buka log di baris terakhir |
| Git | `studio-git` | Changes: diff Unified/Split (scroll horizontal sinkron per sisi), list/tree file, commit. Log: graph commit semua branch, label branch/remote/tag, Pull/Push/Fetch, detail commit |
| Status bar | `studio-status` | Branch, jumlah file berubah (klik = panel Changes), agent aktif, mesin; juga nulis warna tema ke `~/.cache/studio-theme/colors.json` buat Neovim |

Tema: `themes/dracula.json`.

Project, Code Editor, dan auto follow edit agent udah dibuang (berat di MacBook Air); gantinya Neovim + panel Changes + Find.

## Neovim di Studio

- **Config Neovim-nya ikut repo ini** (`nvim/config`), bukan dari dotfiles: `install.sh` masang ke `~/.config/herdr-studio` dan Studio buka Neovim dengan `NVIM_APPNAME=herdr-studio`, jadi `~/.config/nvim` lu gak disentuh. Isinya: mouse, `Ctrl+S`/`Cmd+S` save, Neo-tree (`Ctrl+E`), bufferline, lualine, minimap, Telescope, treesitter, LSP (ts_ls, pyright, kotlin, svelte lewat Mason), gitsigns, diffview, lazygit (`<leader>gg`), toggleterm, which-key. Plugin pakai vim-plug di `~/.local/share/herdr-studio`.
- `install.sh` nyiapin semuanya headless biar pas Studio buka Neovim gak ada output install: plugin (`PlugInstall --sync`), lalu `lua/studio/prepare.lua` (parser treesitter + language server via `MasonInstall`). Parser yang udah dibangun Neovim lu sendiri (`~/.local/share/nvim/site/parser`) disalin dulu, jadi gak perlu compile. Log: `$TMPDIR/herdr-studio-nvim-install.log`. Parser gak di-install tiap start (compiler yang rusak bakal nyampah error); tambah sendiri pakai `:TSInstall <lang>`.
- Coba di luar Studio: `NVIM_APPNAME=herdr-studio nvim`. Ngedit config-nya di `~/.config/herdr-studio`, lalu `./sync-from-local.sh` balikin ke repo.
- **Satu space, satu Neovim.** Tombol Neovim di tab bar (atau `⌘⇧E`, atau klik kanan tab › Open Neovim) buka Neovim di tab baru kalau belum ada, kalau udah ada pindah ke tab-nya. Neovim yang lu buka sendiri dari shell di space itu juga dihitung (gak dibikinin yang kedua), dan file dari Find/Changes/Tail dibuka di situ lewat socket server bawaannya (dicari dengan nanya `HC_TERMINAL_ID` tiap socket). Ikon hijau + titik = lagi jalan di space ini.
- Dibuka kayak `nvim .` di root git folder yang fokus (kalau bukan repo, foldernya sendiri), dengan README.md kebuka di samping File Explorer. Urutan: `README.md`, `AGENTS.md`, `CLAUDE.md`, readme lain, file teks lain di root; gak ada sama sekali → explorer aja.
- File dari Find, Changes, dan Tail dibuka di Neovim yang sama lewat socket `~/.cache/studio-nvim/<space>.sock` (`nvim --listen`, lalu `--remote-expr` + `drop`), bukan bikin tab baru. Neovim jalan tanpa shell: `:q` = tab-nya ketutup.
- Mod lain minta buka file lewat shared state `studio.nvim.req` = `{at, path?, line?, col?, root?, space?, on?}`; `studio-tabs` yang ngejalanin.
- **Send to pane**: klik kanan tab lain › Send to pane → terminal tab itu pindah ke pane kanan di tab yang aktif (enak buat agent di samping Neovim), dan drawer kanan ditutup biar lega. Tab jadi persis dua pane: pane lain yang udah ada balik jadi tab sendiri (tetap jalan, nama dan posisinya dipulihin), pane mod ditutup.
- Tab yang lagi jadi pane tetap punya kepala tab, nempel setelah tab tempat dia masuk (ikon panel + nama): klik = fokus ke pane itu; tombol ⇱, klik tengah, atau klik kanan › Back to its own tab = balik jadi tab sendiri di posisi asalnya.
- **Find**: `⌘⇧O` atau Shift dua kali (lewat Karabiner, lihat bawah) = cari file, `⌘⇧F` = cari teks, `Tab` di dialog = ganti mode. Tombol Search di toolbar juga buka dialog ini (`⌘P` tetap picker bawaan Herdr).
- Shortcut di atas ada di section `layout:Studio` `keys.json`, jadi cuma aktif waktu layout Studio tampil.

### Shift dua kali (Karabiner-Elements)

Herdr cuma ngerti satu chord, jadi Shift-Shift dibikin di Karabiner: rule `karabiner/double-shift.json` ngirim `⌘⇧O` kalau Shift (kiri/kanan) ditekan dua kali dalam 0,5 detik, cuma waktu Herdr (`dev.herdr.app`) di depan. `install.sh` masang rule ini kalau `~/.config/karabiner/karabiner.json` ada (backup otomatis, gak dobel); manual: `python3 karabiner/apply.py`.

## Neovim ikut tema Studio

`install.sh` juga masang colorscheme `studio` sebagai start package (ke-load tanpa ngubah `init.lua`), buat Neovim Studio (`~/.local/share/herdr-studio/site/pack/studio/start/studio-theme`) dan Neovim lu sendiri (`~/.local/share/nvim/site/pack/…`).

- `studio-status` nulis warna tema yang tampil ke `~/.cache/studio-theme/colors.json` tiap temanya berubah (dicek per detik, ditulis cuma kalau beda).
- Di terminal Herdr (`$HC_TERMINAL_ID` ada), Neovim otomatis pindah ke `studio` waktu start, lalu nge-watch file itu: ganti tema di theme picker → semua Neovim yang kebuka ikut ganti warna, termasuk terang/gelap.
- Warna syntax pakai slot ANSI tema (`keyword` = ansi5, `string` = ansi3, `function` = ansi2, `type` = ansi6, angka/konstanta = ansi4, komentar = muted). Neo-tree pakai warna `chrome` kayak drawer; float/Telescope/menu pakai `popover`; terminal di dalam Neovim (toggleterm, lazygit) dapat 16 warna ANSI tema.
- lualine: pakai `theme = 'auto'` supaya ngambil tema lualine `studio`.
- Di luar Herdr colorscheme dari config tetap dipakai. `vim.g.studio_theme = false` di `init.lua` = gak ikut; `true` = pakai juga di luar Herdr; `:colorscheme studio` kapan aja.
- Cuma mesin ini: Neovim di mesin remote tetap pakai colorscheme-nya sendiri.

## Pasang

```sh
git clone https://github.com/utsmannn/studio-herdr-mod.git
cd studio-herdr-mod
./install.sh               # layout, tema, mod, shortcut Studio, rule Karabiner (kalau ada)
./install.sh --statusline  # sekalian: kuota tracker dari status line Claude Code & agy
```

Lalu pindah ke layout-nya: `herdr-app do layout.switch --name Studio`, `⌘⇧L`, atau Settings › Look.

`install.sh` gak menyentuh layout atau mod bawaan Herdr. `keys.json` cuma ditambah section `layout:Studio` (`⌘⇧O`, `⌘⇧F`, `⌘⇧E`) dan section `mod:studio-editor` lama dibuang (backup otomatis). Mod yang udah pensiun (`studio-project`, `studio-editor`) dihapus dari `~/.config/herdr-app/mods`. `--statusline` menambahkan potongan di `statusline/` ke akhir `~/.claude/status-line.sh` dan `~/.gemini/antigravity-cli/statusline.sh` kalau ada (backup otomatis, gak dobel kalau dijalankan lagi).

## Kuota tracker

Script status line menulis ringkasan per terminal ke `~/.cache/agent-quota/<HC_TERMINAL_ID>.json` (cuma kalau isinya berubah), lalu toolbar membacanya buat agent yang kelihatan di layar. Agent tanpa file itu dibaca dari teks status line di layarnya (`hc read`).

- Claude Code: email dari `~/.claude.json`, kuota dari `rate_limits` (5h, 7d).
- agy: plan + kuota Gemini dari stdin status line, email dari log `~/.gemini/antigravity-cli/cli.log`.

Butuh `jq`.

## Tail: log live dari agent

Agent (atau lu sendiri) nampilin log di panel Tail pakai perintah `studio-tail` (dipasang `install.sh` ke `~/.local/bin`):

```sh
studio-tail run --name build -- npm run build   # jalan di background, output + exit code tampil live
studio-tail add /path/to/server.log             # tampilkan file log yang udah ada / lagi ditulis
studio-tail show [id|file]                      # buka panel Tail
studio-tail rm <id|file>                        # berhenti nampilin (file tetap ada)
studio-tail ls
```

`--quiet` = daftar aja tanpa buka panel. Tiap log dicatat atas nama terminalnya (`$HC_TERMINAL_ID`), jadi panel ikut agent yang lagi fokus. Registry ada di `~/.cache/studio-tail/`, log dari `run` di `~/.cache/studio-tail/logs/` (dibersihkan setelah 7 hari).

## Mesin lain (remote)

Agent di mesin lain yang kebuka di Herdr (`hc machine ls`, terminal `mesin/tN`) juga diikuti:

- **Tail**: registry `~/.cache/studio-tail` di mesin itu dibaca lewat herdr-core (`exec` dengan `on`), satu request berisi daftar log, ukuran, dan byte baru log yang tampil (sekitar tiap 0,8 detik buat log yang lagi dibuka, 2 detik buat sisanya, 6 detik kalau panel ketutup). Id dan agent dapat awalan `mesin/`, path di footer `mesin:/path`. Stop, hapus, dan buka di Neovim jalan di mesin itu (Neovim-nya jalan di mesin itu juga, di space mesin itu). Agent di sana butuh `studio-tail` juga (`./install.sh` di mesin itu, atau salin `mods/studio-tail/bin/studio-tail` ke PATH-nya kalau mesinnya gak pakai Herdr).
- **Changes dan Find** jalan di mesin space yang fokus (`git`/`rg` lewat `exec` dengan `on`).

## Update dari mesin ini

```sh
./sync-from-local.sh   # salin layout/tema/mod dari ~/.config/herdr-app ke repo
git add -A && git commit -m "..." && git push
```

## Perintah (bisa dipasang di keys.json atau dipanggil `herdr-app do`)

- `studio-tabs.nvim`, `.find-files`, `.find-text`
- `studio-tail.follow`, `.wrap`, `.clear`, `.next`, `.prev`
- `studio-git.changes`, `.log`, `.split`, `.unified`, `.list`, `.tree`, `.scroll-left`, `.scroll-right`

## Catatan

- Nama layout di Herdr gak boleh pakai spasi; huruf besar, `_`, `-` boleh.
- macOS (APFS) gak membedakan huruf besar-kecil di nama file: `Studio.json` dan `studio.json` itu file yang sama.
- Bikin `mod.json` dulu sebelum file lain kalau nambah mod baru: Herdr langsung nempelin folder mod baru tanpa `mod.json` ke layout yang tampil (`install.sh` udah nyalin `mod.json` duluan).
- Ikon file/folder: [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) 5.40.0, lisensi MIT (`mods/studio-git/icons/LICENSE-material-icon-theme.txt`), dipakai Git, Changes, dan Find.

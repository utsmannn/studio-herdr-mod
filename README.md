# Studio — layout Herdr app

Layout untuk [Herdr app](https://herdr.dev) bergaya IDE JetBrains (New UI): toolbar di atas, strip tool window kiri–kanan, drawer Project/Spaces di kiri, Agents/Code Editor/Tail di kanan, Git di bawah, dan status bar. Semua warna ngikut tema yang dipilih; tema bawaannya Dracula.

Dites di Herdr app 0.1.18 (macOS).

## Isi

| Bagian | Mod | Fungsi |
|---|---|---|
| Toolbar | `studio-toolbar` | Pemilih space, branch aktif, chip kuota + email per agent yang kelihatan di layar (jam reset ala status line), New agent, Search, Settings |
| Strip tool window | `studio-rail` | Tombol ikon kiri/kanan buat buka-tutup drawer; agent yang di-pin nongol di strip kiri di bawah Spaces (ikon + label + titik status, klik = fokus, klik kanan = unpin); ikon bersama ada di `mods/studio-rail/icons/` |
| Tab | `studio-tabs` | Tab datar ala JetBrains, garis bawah accent di tab aktif |
| Project | `studio-project` | Tree file dengan logo tiap bahasa (Material Icon Theme), warna status Git, penanda file yang lagi diedit agent, tombol target buat auto follow (repo lokal maupun di mesin lain) |
| Spaces | `studio-spaces` | Space per mesin, bisa dibuka ke tab-tabnya; klik kanan baris agent = pin/unpin ke strip kiri (yang di-pin ada ikon pin) |
| Agents | `studio-agents` | Daftar agent compact (status, file yang diedit), tombol pin waktu baris di-hover (atau klik kanan) buat mindahin agent ke strip kiri, kolom tanya dengan ikon agent buat mulai agent baru |
| Code Editor | `studio-editor` | Editor dengan Save/⌘S; editan agent tampil di "agent view" (baris yang berubah di tengah + highlight, terkunci selama agent masih ngedit) |
| Tail | `studio-tail` | Log live dari agent yang kerja di background (`studio-tail add/run`): warna ANSI, tanda ERROR/WARN, filter, wrap, follow ujung, Stop. Ikut agent/workspace yang fokus (termasuk agent di mesin lain); agent tanpa log → drawer balik ke Agents/Code Editor |
| Git | `studio-git` | Changes: diff Unified/Split (scroll horizontal sinkron per sisi), list/tree file, commit. Log: graph commit semua branch, label branch/remote/tag, Pull/Push/Fetch, detail commit |
| Status bar | `studio-status` | Branch, jumlah file berubah, agent aktif, file yang lagi diedit agent, mesin; juga menjalankan pelacak edit agent |

Tema: `themes/dracula.json`.

## Pasang

```sh
git clone https://github.com/utsmannn/studio-herdr-mod.git
cd studio-herdr-mod
./install.sh               # layout, tema, mod, dan ⌘S buat Code Editor
./install.sh --statusline  # sekalian: kuota tracker dari status line Claude Code & agy
```

Lalu pindah ke layout-nya: `herdr-app do layout.switch --name Studio`, `⌘⇧L`, atau Settings › Look.

`install.sh` gak menyentuh layout atau mod bawaan Herdr. `keys.json` cuma ditambah section `mod:studio-editor` (backup otomatis). `--statusline` menambahkan potongan di `statusline/` ke akhir `~/.claude/status-line.sh` dan `~/.gemini/antigravity-cli/statusline.sh` kalau ada (backup otomatis, gak dobel kalau dijalankan lagi).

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

- **Tail**: registry `~/.cache/studio-tail` di mesin itu dibaca lewat herdr-core (`exec` dengan `on`), satu request berisi daftar log, ukuran, dan byte baru log yang tampil (sekitar tiap 0,8 detik buat log yang lagi dibuka, 2 detik buat sisanya, 6 detik kalau panel ketutup). Id dan agent dapat awalan `mesin/`, path di footer `mesin:/path`. Stop, hapus, dan buka di Code Editor jalan di mesin itu. Agent di sana butuh `studio-tail` juga (`./install.sh` di mesin itu, atau salin `mods/studio-tail/bin/studio-tail` ke PATH-nya kalau mesinnya gak pakai Herdr).
- **Auto follow file**: repo tempat agent remote lagi `working` dicek tiap 1,5 detik di mesin itu (`find -newer` dengan file penanda di `$TMPDIR`, folder build/`node_modules` dilewati), lalu dikreditkan ke agent seperti biasa. Project, Code Editor (read-only buat file remote), kartu Agents, dan status bar ikut. `studio.follow` sekarang `{root, on}`.

## Update dari mesin ini

```sh
./sync-from-local.sh   # salin layout/tema/mod dari ~/.config/herdr-app ke repo
git add -A && git commit -m "..." && git push
```

## Perintah (bisa dipasang di keys.json atau dipanggil `herdr-app do`)

- `studio-project.follow` — nyala/matikan auto follow
- `studio-editor.save`, `.open-latest`, `.toggle-wrap`, `.close`
- `studio-tail.follow`, `.wrap`, `.clear`, `.next`, `.prev`
- `studio-git.changes`, `.log`, `.split`, `.unified`, `.list`, `.tree`, `.scroll-left`, `.scroll-right`

## Catatan

- Nama layout di Herdr gak boleh pakai spasi; huruf besar, `_`, `-` boleh.
- macOS (APFS) gak membedakan huruf besar-kecil di nama file: `Studio.json` dan `studio.json` itu file yang sama.
- Bikin `mod.json` dulu sebelum file lain kalau nambah mod baru: Herdr langsung nempelin folder mod baru tanpa `mod.json` ke layout yang tampil (`install.sh` udah nyalin `mod.json` duluan).
- Pelacak edit agent cuma bekerja buat agent di mesin ini yang dijalankan di folder project (bukan `~`).
- Ikon file/folder: [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme) 5.40.0, lisensi MIT (`mods/studio-project/icons/LICENSE-material-icon-theme.txt`).

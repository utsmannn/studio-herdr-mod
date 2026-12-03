-- lualine theme for the Studio colorscheme; `theme = 'auto'` picks it up by name.
-- lualine loads this file fresh on every ColorScheme, so it follows theme changes.
local p = require('studio_theme').current
if not p then
    local st = require('studio_theme')
    local data = vim.json.decode(io.open(st.file()):read('*a'))
    p = st.palette(data)
end

local function mode(color, ink)
    return {
        a = { fg = ink or p.bg, bg = color, gui = 'bold' },
        b = { fg = p.ui_fg, bg = p.raised },
        c = { fg = p.muted, bg = p.chrome },
    }
end

return {
    normal = mode(p.accent, p.accent_fg),
    insert = mode(p.green),
    visual = mode(p.magenta),
    replace = mode(p.red),
    command = mode(p.yellow),
    terminal = mode(p.cyan),
    inactive = {
        a = { fg = p.muted, bg = p.chrome, gui = 'bold' },
        b = { fg = p.muted, bg = p.chrome },
        c = { fg = p.dim, bg = p.chrome },
    },
}

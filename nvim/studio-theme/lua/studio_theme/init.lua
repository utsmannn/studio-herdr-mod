-- Studio colorscheme: Neovim follows the theme shown in Herdr's Studio layout.
--
-- The studio-status mod writes the shown theme's colors to
-- ~/.cache/studio-theme/colors.json whenever they change. This module turns
-- them into highlight groups and watches the file, so picking another theme in
-- Herdr recolors every open Neovim. Syntax colors use the same theme slots as
-- Studio's Code Editor (mods/studio-editor/syntax.js), so both read alike.
local M = {}
local uv = vim.uv or vim.loop

function M.file()
    return vim.g.studio_theme_file or (vim.env.HOME .. '/.cache/studio-theme/colors.json')
end

local function read_text()
    local f = io.open(M.file(), 'r')
    if not f then return nil end
    local text = f:read('*a')
    f:close()
    return text
end

local function decode(text)
    if not text then return nil end
    local ok, data = pcall(vim.json.decode, text)
    if ok and type(data) == 'table' and type(data.colors) == 'table' and data.colors.background then
        return data
    end
    return nil
end

function M.available()
    return decode(read_text()) ~= nil
end

-- Colors ---------------------------------------------------------------------

local function rgb(hex)
    return tonumber(hex:sub(2, 3), 16), tonumber(hex:sub(4, 5), 16), tonumber(hex:sub(6, 7), 16)
end

-- `a` at opacity t over `b`.
local function mix(a, b, t)
    local ar, ag, ab = rgb(a)
    local br, bg, bb = rgb(b)
    local function ch(x, y) return math.floor(x * t + y * (1 - t) + 0.5) end
    return string.format('#%02x%02x%02x', ch(ar, br), ch(ag, bg), ch(ab, bb))
end

-- Herdr colors may carry alpha (#rrggbbaa, e.g. hover and border): flatten over `base`.
local function solid(c, base)
    if type(c) ~= 'string' or not c:match('^#%x%x%x%x%x%x') then return nil end
    if #c == 9 and base then return mix(c:sub(1, 7), base, tonumber(c:sub(8, 9), 16) / 255) end
    return c:sub(1, 7)
end

local function luminance(hex)
    local r, g, b = rgb(hex)
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
end

function M.palette(data)
    local c = data.colors
    local bg = solid(c.background, '#000000')
    local function get(name, fallback) return solid(c[name], bg) or fallback end
    local fg = get('terminal_foreground') or get('foreground', '#cccccc')
    local p = {
        bg = bg,
        fg = fg,
        ui_fg = get('foreground', fg),
        canvas = get('canvas', bg),
        chrome = get('chrome', bg),
        surface = get('surface', bg),
        popover = get('popover', bg),
        raised = get('raised', bg),
        hover = get('hover', bg),
        selected = get('selected', bg),
        selection = get('selection', mix(fg, bg, 0.2)),
        border = get('border', mix(fg, bg, 0.15)),
        input = get('input', mix(fg, bg, 0.25)),
        muted = get('muted', mix(fg, bg, 0.6)),
        dim = get('dim', mix(fg, bg, 0.45)),
        accent = get('accent', fg),
        accent_fg = get('accent_foreground', bg),
        cursor = get('cursor', fg),
        dark = luminance(bg) < 0.5,
    }
    for i = 0, 15 do p['ansi' .. i] = get('ansi' .. i, fg) end
    -- Studio Code Editor slots (mods/studio-editor/syntax.js)
    p.keyword, p.string, p.comment, p.func = p.ansi5, p.ansi3, p.muted, p.ansi2
    p.type, p.number, p.property, p.tag, p.attr = p.ansi6, p.ansi4, p.ansi6, p.ansi5, p.ansi2
    p.red, p.green, p.yellow, p.blue, p.magenta, p.cyan = p.ansi1, p.ansi2, p.ansi3, p.ansi4, p.ansi5, p.ansi6
    p.tint = function(color, t) return mix(color, bg, t) end
    return p
end

-- Highlight groups -----------------------------------------------------------

function M.groups(p)
    local t = p.tint
    local g = {
        -- Editor
        Normal = { fg = p.fg, bg = p.bg },
        NormalNC = { fg = p.fg, bg = p.bg },
        NormalFloat = { fg = p.fg, bg = p.popover },
        FloatBorder = { fg = p.input, bg = p.popover },
        FloatTitle = { fg = p.accent, bg = p.popover, bold = true },
        FloatFooter = { fg = p.muted, bg = p.popover },
        Cursor = { fg = p.bg, bg = p.cursor },
        lCursor = { link = 'Cursor' },
        TermCursor = { fg = p.bg, bg = p.cursor },
        CursorLine = { bg = p.hover },
        CursorColumn = { bg = p.hover },
        ColorColumn = { bg = p.raised },
        CursorLineNr = { fg = p.accent, bold = true },
        LineNr = { fg = p.dim },
        LineNrAbove = { link = 'LineNr' },
        LineNrBelow = { link = 'LineNr' },
        SignColumn = { bg = p.bg },
        FoldColumn = { fg = p.dim, bg = p.bg },
        Folded = { fg = p.muted, bg = p.raised },
        Visual = { bg = p.selection },
        VisualNOS = { bg = p.selection },
        Search = { fg = p.bg, bg = p.yellow },
        CurSearch = { fg = p.accent_fg, bg = p.accent, bold = true },
        IncSearch = { link = 'CurSearch' },
        Substitute = { fg = p.bg, bg = p.red },
        MatchParen = { fg = p.accent, bg = p.selected, bold = true },
        NonText = { fg = p.dim },
        Whitespace = { fg = p.border },
        SpecialKey = { fg = p.dim },
        EndOfBuffer = { fg = p.bg },
        Conceal = { fg = p.dim },
        Directory = { fg = p.blue },
        Title = { fg = p.accent, bold = true },
        Pmenu = { fg = p.fg, bg = p.popover },
        PmenuSel = { bg = p.selected, bold = true },
        PmenuKind = { fg = p.type, bg = p.popover },
        PmenuKindSel = { fg = p.type, bg = p.selected },
        PmenuExtra = { fg = p.muted, bg = p.popover },
        PmenuExtraSel = { fg = p.muted, bg = p.selected },
        PmenuSbar = { bg = p.raised },
        PmenuThumb = { bg = p.dim },
        PmenuMatch = { fg = p.accent, bg = p.popover, bold = true },
        PmenuMatchSel = { fg = p.accent, bg = p.selected, bold = true },
        WildMenu = { bg = p.selected },
        StatusLine = { fg = p.ui_fg, bg = p.chrome },
        StatusLineNC = { fg = p.muted, bg = p.chrome },
        TabLine = { fg = p.muted, bg = p.chrome },
        TabLineFill = { bg = p.chrome },
        TabLineSel = { fg = p.ui_fg, bg = p.bg, bold = true },
        WinBar = { fg = p.ui_fg, bg = p.bg },
        WinBarNC = { fg = p.muted, bg = p.bg },
        WinSeparator = { fg = p.border, bg = p.bg },
        VertSplit = { link = 'WinSeparator' },
        QuickFixLine = { bg = p.selected },
        ModeMsg = { fg = p.ui_fg, bold = true },
        MsgArea = { fg = p.fg },
        MoreMsg = { fg = p.green },
        Question = { fg = p.green },
        ErrorMsg = { fg = p.red },
        WarningMsg = { fg = p.yellow },
        SpellBad = { undercurl = true, sp = p.red },
        SpellCap = { undercurl = true, sp = p.yellow },
        SpellLocal = { undercurl = true, sp = p.cyan },
        SpellRare = { undercurl = true, sp = p.magenta },

        -- Diff
        DiffAdd = { bg = t(p.green, 0.18) },
        DiffDelete = { fg = t(p.red, 0.6), bg = t(p.red, 0.14) },
        DiffChange = { bg = t(p.blue, 0.12) },
        DiffText = { bg = t(p.blue, 0.32) },
        Added = { fg = p.green },
        Changed = { fg = p.blue },
        Removed = { fg = p.red },
        diffAdded = { fg = p.green },
        diffRemoved = { fg = p.red },
        diffChanged = { fg = p.blue },
        diffFile = { fg = p.accent, bold = true },
        diffLine = { fg = p.cyan },

        -- Syntax (same slots as Studio's Code Editor)
        Comment = { fg = p.comment, italic = true },
        Constant = { fg = p.number },
        String = { fg = p.string },
        Character = { fg = p.string },
        Number = { fg = p.number },
        Boolean = { fg = p.number },
        Float = { fg = p.number },
        Identifier = { fg = p.fg },
        Function = { fg = p.func },
        Statement = { fg = p.keyword },
        Conditional = { fg = p.keyword },
        Repeat = { fg = p.keyword },
        Label = { fg = p.keyword },
        Operator = { fg = p.keyword },
        Keyword = { fg = p.keyword },
        Exception = { fg = p.keyword },
        PreProc = { fg = p.keyword },
        Include = { fg = p.keyword },
        Define = { fg = p.keyword },
        Macro = { fg = p.keyword },
        PreCondit = { fg = p.keyword },
        Type = { fg = p.type },
        StorageClass = { fg = p.keyword },
        Structure = { fg = p.type },
        Typedef = { fg = p.type },
        Special = { fg = p.cyan },
        SpecialChar = { fg = p.cyan },
        Tag = { fg = p.tag },
        Delimiter = { fg = p.fg },
        SpecialComment = { fg = p.comment, italic = true },
        Debug = { fg = p.red },
        Underlined = { fg = p.cyan, underline = true },
        Ignore = { fg = p.dim },
        Error = { fg = p.red },
        Todo = { fg = p.accent_fg, bg = p.accent, bold = true },

        -- Tree-sitter
        ['@variable'] = { fg = p.fg },
        ['@variable.builtin'] = { fg = p.keyword, italic = true },
        ['@variable.parameter'] = { fg = p.fg, italic = true },
        ['@variable.member'] = { fg = p.property },
        ['@property'] = { fg = p.property },
        ['@constant'] = { fg = p.number },
        ['@constant.builtin'] = { fg = p.number },
        ['@constant.macro'] = { fg = p.number },
        ['@module'] = { fg = p.type },
        ['@label'] = { fg = p.keyword },
        ['@string'] = { fg = p.string },
        ['@string.escape'] = { fg = p.cyan },
        ['@string.regexp'] = { fg = p.cyan },
        ['@string.special'] = { fg = p.cyan },
        ['@string.special.url'] = { fg = p.cyan, underline = true },
        ['@character'] = { fg = p.string },
        ['@number'] = { fg = p.number },
        ['@boolean'] = { fg = p.number },
        ['@type'] = { fg = p.type },
        ['@type.builtin'] = { fg = p.type, italic = true },
        ['@attribute'] = { fg = p.attr },
        ['@function'] = { fg = p.func },
        ['@function.builtin'] = { fg = p.func },
        ['@function.call'] = { fg = p.func },
        ['@function.method'] = { fg = p.func },
        ['@function.method.call'] = { fg = p.func },
        ['@constructor'] = { fg = p.type },
        ['@operator'] = { fg = p.keyword },
        ['@keyword'] = { fg = p.keyword },
        ['@punctuation.delimiter'] = { fg = p.fg },
        ['@punctuation.bracket'] = { fg = p.fg },
        ['@punctuation.special'] = { fg = p.keyword },
        ['@comment'] = { link = 'Comment' },
        ['@comment.error'] = { fg = p.red, bold = true },
        ['@comment.warning'] = { fg = p.yellow, bold = true },
        ['@comment.todo'] = { link = 'Todo' },
        ['@comment.note'] = { fg = p.blue, bold = true },
        ['@markup.heading'] = { fg = p.blue, bold = true },
        ['@markup.strong'] = { bold = true },
        ['@markup.italic'] = { italic = true },
        ['@markup.strikethrough'] = { strikethrough = true },
        ['@markup.underline'] = { underline = true },
        ['@markup.raw'] = { fg = p.green },
        ['@markup.link'] = { fg = p.cyan },
        ['@markup.link.url'] = { fg = p.cyan, underline = true },
        ['@markup.link.label'] = { fg = p.cyan },
        ['@markup.quote'] = { fg = p.comment, italic = true },
        ['@markup.list'] = { fg = p.keyword },
        ['@tag'] = { fg = p.tag },
        ['@tag.builtin'] = { fg = p.tag },
        ['@tag.attribute'] = { fg = p.attr },
        ['@tag.delimiter'] = { fg = p.muted },
        ['@diff.plus'] = { fg = p.green },
        ['@diff.minus'] = { fg = p.red },
        ['@diff.delta'] = { fg = p.blue },

        -- Diagnostics and LSP
        DiagnosticError = { fg = p.red },
        DiagnosticWarn = { fg = p.yellow },
        DiagnosticInfo = { fg = p.blue },
        DiagnosticHint = { fg = p.cyan },
        DiagnosticOk = { fg = p.green },
        DiagnosticUnderlineError = { undercurl = true, sp = p.red },
        DiagnosticUnderlineWarn = { undercurl = true, sp = p.yellow },
        DiagnosticUnderlineInfo = { undercurl = true, sp = p.blue },
        DiagnosticUnderlineHint = { undercurl = true, sp = p.cyan },
        DiagnosticVirtualTextError = { fg = p.red, bg = t(p.red, 0.1) },
        DiagnosticVirtualTextWarn = { fg = p.yellow, bg = t(p.yellow, 0.1) },
        DiagnosticVirtualTextInfo = { fg = p.blue, bg = t(p.blue, 0.1) },
        DiagnosticVirtualTextHint = { fg = p.cyan, bg = t(p.cyan, 0.1) },
        DiagnosticUnnecessary = { fg = p.dim },
        LspReferenceText = { bg = p.selected },
        LspReferenceRead = { bg = p.selected },
        LspReferenceWrite = { bg = p.selected, underline = true },
        LspInlayHint = { fg = p.dim, italic = true },
        LspSignatureActiveParameter = { fg = p.accent, bold = true },

        -- Git signs
        GitSignsAdd = { fg = p.green },
        GitSignsChange = { fg = p.blue },
        GitSignsDelete = { fg = p.red },
        GitSignsCurrentLineBlame = { fg = p.dim, italic = true },

        -- File explorer: the side panel color, like Studio's Project drawer
        NeoTreeNormal = { fg = p.ui_fg, bg = p.chrome },
        NeoTreeNormalNC = { fg = p.ui_fg, bg = p.chrome },
        NeoTreeEndOfBuffer = { fg = p.chrome, bg = p.chrome },
        NeoTreeWinSeparator = { fg = p.border, bg = p.bg },
        NeoTreeCursorLine = { bg = p.selected },
        NeoTreeRootName = { fg = p.accent, bold = true },
        NeoTreeDirectoryName = { fg = p.ui_fg },
        NeoTreeDirectoryIcon = { fg = p.accent },
        NeoTreeFileName = { fg = p.ui_fg },
        NeoTreeFileNameOpened = { fg = p.accent },
        NeoTreeIndentMarker = { fg = p.border },
        NeoTreeExpander = { fg = p.dim },
        NeoTreeDotfile = { fg = p.muted },
        NeoTreeGitAdded = { fg = p.green },
        NeoTreeGitModified = { fg = p.blue },
        NeoTreeGitDeleted = { fg = p.red },
        NeoTreeGitUntracked = { fg = p.green, italic = true },
        NeoTreeGitIgnored = { fg = p.dim },
        NeoTreeGitConflict = { fg = p.red, bold = true },
        NeoTreeTitleBar = { fg = p.accent_fg, bg = p.accent },
        NeoTreeFloatBorder = { link = 'FloatBorder' },

        -- Telescope
        TelescopeNormal = { fg = p.fg, bg = p.popover },
        TelescopeBorder = { fg = p.input, bg = p.popover },
        TelescopeTitle = { fg = p.accent, bg = p.popover, bold = true },
        TelescopePromptPrefix = { fg = p.accent, bg = p.popover },
        TelescopeSelection = { bg = p.selected, bold = true },
        TelescopeSelectionCaret = { fg = p.accent, bg = p.selected },
        TelescopeMatching = { fg = p.accent, bold = true },
        TelescopeMultiSelection = { fg = p.magenta },

        -- Which-key, completion, indent guides
        WhichKey = { fg = p.accent },
        WhichKeyGroup = { fg = p.cyan },
        WhichKeyDesc = { fg = p.fg },
        WhichKeySeparator = { fg = p.dim },
        WhichKeyNormal = { bg = p.popover },
        WhichKeyBorder = { link = 'FloatBorder' },
        CmpItemAbbr = { fg = p.fg },
        CmpItemAbbrMatch = { fg = p.accent, bold = true },
        CmpItemAbbrMatchFuzzy = { fg = p.accent },
        CmpItemAbbrDeprecated = { fg = p.dim, strikethrough = true },
        CmpItemKind = { fg = p.type },
        CmpItemMenu = { fg = p.muted },
        IblIndent = { fg = p.border, nocombine = true },
        IblScope = { fg = p.dim, nocombine = true },
        IblWhitespace = { fg = p.border, nocombine = true },
    }
    return g
end

-- Apply and follow -------------------------------------------------------------

local applied_text

function M.apply()
    local text = read_text()
    local data = decode(text)
    if not data then return false end
    local p = M.palette(data)

    vim.cmd('highlight clear')
    if vim.fn.exists('syntax_on') == 1 then vim.cmd('syntax reset') end
    -- Unset the name first: setting 'background' reloads the scheme named there.
    vim.g.colors_name = nil
    vim.o.termguicolors = true
    local want = p.dark and 'dark' or 'light'
    if vim.o.background ~= want then vim.o.background = want end
    vim.g.colors_name = 'studio'

    for name, spec in pairs(M.groups(p)) do vim.api.nvim_set_hl(0, name, spec) end
    -- :terminal, toggleterm and lazygit get the same 16 colors as Herdr's terminals
    for i = 0, 15 do vim.g['terminal_color_' .. i] = p['ansi' .. i] end

    M.current = p
    applied_text = text
    M.watch()
    return true
end

-- Recolor when the theme file changes (Herdr replaces it atomically, so watch the folder).
function M.watch()
    if M.watcher then return end
    local w = uv.new_fs_event()
    local timer = uv.new_timer()
    if not w or not timer then return end
    local ok = w:start(vim.fs.dirname(M.file()), {}, function(err)
        if err then return end
        timer:stop()
        timer:start(150, 0, vim.schedule_wrap(function()
            if vim.g.colors_name ~= 'studio' then return end
            local text = read_text()
            if text and text ~= applied_text and decode(text) then vim.cmd.colorscheme('studio') end
        end))
    end)
    if ok then M.watcher = w end
end

return M

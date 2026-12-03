local opt = vim.opt
local g = vim.g
local map = vim.keymap.set

-- Compatibility shim: ft_to_lang for older/newer Neovim versions
-- Use rawset to bypass potential metatable protection
if vim.treesitter and vim.treesitter.language then
    local lang = vim.treesitter.language
    if not lang.get_lang then
        rawset(lang, 'get_lang', function(ft) return ft end)
    end
    if not lang.ft_to_lang then
        rawset(lang, 'ft_to_lang', lang.get_lang)
    end
end

-- Leader key (Space)
g.mapleader = ' '
g.maplocalleader = ' '

-- Disable ALE LSP BEFORE plugins load (prevents conflict with nvim-lspconfig)
g.ale_disable_lsp = 1

-- UI
opt.number = true
opt.termguicolors = true
opt.background = 'dark'
opt.signcolumn = 'yes'     -- Always show sign column
opt.cursorline = true      -- Highlight current line

-- Tabs & Indentation
opt.expandtab = true
opt.shiftwidth = 4
opt.softtabstop = 4
opt.autoindent = true

-- Behavior
opt.mouse = 'a'
opt.clipboard = 'unnamedplus'
opt.scrolloff = 8          -- Keep 8 lines above/below cursor
opt.updatetime = 250       -- Faster updates
opt.timeoutlen = 300       -- Faster which-key popup

-- Search
opt.ignorecase = true
opt.smartcase = true

-- Splits
opt.splitright = true
opt.splitbelow = true

-- Syntax
vim.cmd('syntax on')

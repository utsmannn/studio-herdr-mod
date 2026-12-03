local fn = vim.fn

-- Auto-install vim-plug (Neovim path)
local plug_path = fn.stdpath('data') .. '/site/autoload/plug.vim'
if fn.filereadable(plug_path) == 0 then
    fn.system({
        'curl', '-fLo', plug_path, '--create-dirs',
        'https://raw.githubusercontent.com/junegunn/vim-plug/master/plug.vim'
    })
    -- Source vim-plug after install
    vim.cmd('source ' .. plug_path)
end

local Plug = fn['plug#']

vim.call('plug#begin', fn.stdpath('data') .. '/plugged')

-- Python
Plug('davidhalter/jedi-vim')

-- UI
Plug('morhetz/gruvbox')
Plug('nvim-lualine/lualine.nvim')
Plug('akinsho/bufferline.nvim', { ['tag'] = '*' })
Plug('goolord/alpha-nvim')

-- File Explorer (Neo-tree)
Plug('nvim-neo-tree/neo-tree.nvim', { ['branch'] = 'v3.x' })
Plug('MunifTanjim/nui.nvim')

-- Linter
Plug('dense-analysis/ale')

-- Telescope
Plug('nvim-telescope/telescope.nvim', { ['tag'] = 'v0.2.2' })
Plug('nvim-lua/plenary.nvim')

-- Treesitter
Plug('nvim-treesitter/nvim-treesitter', { ['branch'] = 'main', ['do'] = ':TSUpdate' })

-- LSP
Plug('neovim/nvim-lspconfig')
Plug('williamboman/mason.nvim')
Plug('williamboman/mason-lspconfig.nvim')

-- Completion
Plug('hrsh7th/nvim-cmp')
Plug('hrsh7th/cmp-nvim-lsp')

-- Comment
Plug('numToStr/Comment.nvim')

-- Smooth scrolling
Plug('karb94/neoscroll.nvim')

-- Which-key (keybinding helper)
Plug('folke/which-key.nvim')

-- Git
Plug('lewis6991/gitsigns.nvim')
Plug('sindrets/diffview.nvim')

-- Autopairs
Plug('windwp/nvim-autopairs')

-- Indent guides
Plug('lukas-reineke/indent-blankline.nvim')

-- Terminal
Plug('akinsho/toggleterm.nvim', { ['tag'] = '*' })

-- Quick jump
Plug('ggandor/leap.nvim')

-- Minimap
Plug('wfxr/minimap.vim')

vim.call('plug#end')

-- First start (or a plugin added here): install what is missing, then load the config again.
local missing = vim.tbl_filter(function(p) return fn.isdirectory(p.dir) == 0 end, vim.tbl_values(vim.g.plugs or {}))
if #missing > 0 and #vim.api.nvim_list_uis() > 0 then
    vim.api.nvim_create_autocmd('VimEnter', {
        once = true,
        callback = function() vim.cmd('PlugInstall --sync | source $MYVIMRC') end,
    })
end

-- Herdr Studio's Neovim (NVIM_APPNAME=herdr-studio): the editor Studio opens.
-- Installed by studio-herdr-mod's install.sh into ~/.config/herdr-studio; your own
-- ~/.config/nvim is untouched. Try it outside Studio: NVIM_APPNAME=herdr-studio nvim

-- Core
require('core.providers')
require('core.options')
require('core.keymaps')

-- Plugins
require('plugins')
require('plugins.ale')
require('plugins.theme')
require('plugins.lualine')
require('plugins.bufferline')
require('plugins.alpha')
require('plugins.neo-tree')
require('plugins.telescope')
require('plugins.treesitter')
require('plugins.lsp')
require('plugins.cmp')
require('plugins.comment')
require('plugins.neoscroll')
require('plugins.which-key')
require('plugins.gitsigns')
require('plugins.diffview')
require('plugins.autopairs')
require('plugins.indent-blankline')
require('plugins.toggleterm')
require('plugins.leap')
require('plugins.minimap')
-- require('plugins.session')

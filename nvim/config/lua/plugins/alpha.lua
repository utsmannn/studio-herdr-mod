local ok, alpha = pcall(require, 'alpha')
if not ok then return end

local dashboard = require('alpha.themes.dashboard')

-- Header
dashboard.section.header.val = {
    '',
    '  _   _                 _           ',
    ' | \\ | | ___  _____   _(_)_ __ ___  ',
    ' |  \\| |/ _ \\/ _ \\ \\ / / | \'_ ` _ \\ ',
    ' | |\\  |  __/ (_) \\ V /| | | | | | |',
    ' |_| \\_|\\___|\\___/ \\_/ |_|_| |_| |_|',
    '',
}

-- Buttons
dashboard.section.buttons.val = {
    dashboard.button('f', '  Find file', '<cmd>Telescope find_files<cr>'),
    dashboard.button('r', '  Recent files', '<cmd>Telescope oldfiles<cr>'),
    dashboard.button('g', '  Find text', '<cmd>Telescope live_grep<cr>'),
    dashboard.button('e', '  New file', '<cmd>ene<cr>'),
    dashboard.button('c', '  Config', '<cmd>e ~/.config/nvim/init.lua<cr>'),
    dashboard.button('q', '  Quit', '<cmd>qa<cr>'),
}

-- Footer
dashboard.section.footer.val = 'Herdr Studio'

alpha.setup(dashboard.config)

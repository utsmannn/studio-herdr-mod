local g = vim.g

-- Gruvbox settings
g.gruvbox_contrast_dark = 'hard'

-- Apply colorscheme
local ok, _ = pcall(vim.cmd, 'colorscheme gruvbox')
if not ok then
    vim.notify('Colorscheme gruvbox not found!', vim.log.levels.WARN)
end

local ok, neoscroll = pcall(require, 'neoscroll')
if not ok then return end

neoscroll.setup({
    mappings = {},  -- Disable default mappings, we set our own
    hide_cursor = true,
    stop_eof = true,
    respect_scrolloff = false,
    cursor_scrolls_alone = true,
    easing = 'quadratic',
    duration_multiplier = 1.0,
})

-- Custom mappings with smooth scroll
local keymap = {
    ['<C-j>'] = function() neoscroll.ctrl_d({ duration = 150 }) end,
    ['<C-k>'] = function() neoscroll.ctrl_u({ duration = 150 }) end,
}

for key, func in pairs(keymap) do
    vim.keymap.set({ 'n', 'v', 'x' }, key, func, { silent = true })
end

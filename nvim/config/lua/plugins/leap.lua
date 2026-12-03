local ok, leap = pcall(require, 'leap')
if not ok then return end

leap.setup({})

-- New style mappings (non-deprecated)
vim.keymap.set('n', 's', function()
    leap.leap({ target_windows = { vim.api.nvim_get_current_win() } })
end, { silent = true, desc = 'Leap forward' })

vim.keymap.set('n', 'S', function()
    leap.leap({ target_windows = { vim.api.nvim_get_current_win() }, backward = true })
end, { silent = true, desc = 'Leap backward' })

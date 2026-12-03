local ok, gitsigns = pcall(require, 'gitsigns')
if not ok then return end

gitsigns.setup({
    signs = {
        add          = { text = '+' },
        change       = { text = '~' },
        delete       = { text = '_' },
        topdelete    = { text = '-' },
        changedelete = { text = '~' },
    },
    current_line_blame = false,
    on_attach = function(bufnr)
        local gs = package.loaded.gitsigns
        local map = vim.keymap.set
        local opts = { buffer = bufnr, silent = true }

        -- Navigation
        map('n', ']c', function() gs.next_hunk() end, opts)
        map('n', '[c', function() gs.prev_hunk() end, opts)

        -- Actions
        map('n', '<leader>gs', gs.stage_hunk, opts)
        map('n', '<leader>gr', gs.reset_hunk, opts)
        map('n', '<leader>gp', gs.preview_hunk, opts)
        map('n', '<leader>gb', gs.toggle_current_line_blame, opts)
    end
})

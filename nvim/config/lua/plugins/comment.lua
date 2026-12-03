local ok, comment = pcall(require, 'Comment')
if not ok then return end

comment.setup({
    -- Ctrl+/ untuk toggle comment
    toggler = {
        line = '<C-_>',  -- Ctrl+/ di terminal
        block = '<leader>bc',
    },
    opleader = {
        line = '<C-_>',
        block = '<leader>b',
    },
})

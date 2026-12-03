local ok, wk = pcall(require, 'which-key')
if not ok then return end

wk.setup({
    delay = 300,
    icons = {
        mappings = false,
        breadcrumb = '>',
        separator = ':',
        group = '+',
    },
    win = {
        border = 'rounded',
    },
})

-- Register leader key groups
wk.add({
    { '<leader>f', group = 'Find' },
    { '<leader>g', group = 'Git' },
    { '<leader>l', group = 'LSP' },
    { '<leader>t', group = 'Terminal' },
})

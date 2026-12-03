local cmp_ok, cmp = pcall(require, 'cmp')
if not cmp_ok then return end

cmp.setup({
    sources = cmp.config.sources({
        { name = 'nvim_lsp' },
    }),
    mapping = cmp.mapping.preset.insert({
        ['<C-Space>'] = cmp.mapping.complete(),
        ['<CR>'] = cmp.mapping.confirm({ select = true }),
        ['<Tab>'] = cmp.mapping.select_next_item(),
        ['<S-Tab>'] = cmp.mapping.select_prev_item(),
    }),
})

-- Jedi completion (disable, pakai LSP)
vim.g['jedi#completions_enabled'] = 0

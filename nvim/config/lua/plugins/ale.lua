local g = vim.g

-- Only use ALE for linting, not LSP (ale_disable_lsp set in core/options.lua)
g.ale_linters_explicit = 1

-- Disable ALE on startup, enable after VimEnter to avoid conflicts with session restore
g.ale_enabled = 0

vim.api.nvim_create_autocmd('VimEnter', {
    callback = function()
        vim.defer_fn(function()
            vim.g.ale_enabled = 1
        end, 200)
    end,
    once = true,
})

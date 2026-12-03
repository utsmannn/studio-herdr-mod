-- Language servers (lspconfig names); Studio's install.sh installs them headless.
local servers = { 'ts_ls', 'kotlin_language_server', 'pyright', 'svelte' }

-- Mason setup
local mason_ok, mason = pcall(require, 'mason')
if mason_ok then
    mason.setup()
end

-- Mason LSP config
local mlsp_ok, mason_lsp = pcall(require, 'mason-lspconfig')
if mlsp_ok then
    mason_lsp.setup({ ensure_installed = servers })
end

-- LSP capabilities
local cmp_lsp_ok, cmp_nvim_lsp = pcall(require, 'cmp_nvim_lsp')
local capabilities = cmp_lsp_ok and cmp_nvim_lsp.default_capabilities() or {}

-- LSP Keymaps (applied when LSP attaches to buffer)
vim.api.nvim_create_autocmd('LspAttach', {
    group = vim.api.nvim_create_augroup('UserLspConfig', {}),
    callback = function(ev)
        local map = vim.keymap.set
        local opts = { noremap = true, silent = true, buffer = ev.buf }

        -- Go to definition
        map('n', 'gd', vim.lsp.buf.definition, opts)
        -- Go to declaration
        map('n', 'gD', vim.lsp.buf.declaration, opts)
        -- Hover documentation
        map('n', 'K', vim.lsp.buf.hover, opts)
        -- Go to implementation
        map('n', 'gi', vim.lsp.buf.implementation, opts)
        -- Find references
        map('n', 'gr', vim.lsp.buf.references, opts)
        -- Rename symbol
        map('n', '<leader>r', vim.lsp.buf.rename, opts)
        -- Code actions
        map('n', '<leader>ca', vim.lsp.buf.code_action, opts)
        -- Show diagnostics
        map('n', '<leader>d', vim.diagnostic.open_float, opts)
        -- Navigate diagnostics
        map('n', '[d', vim.diagnostic.goto_prev, opts)
        map('n', ']d', vim.diagnostic.goto_next, opts)
    end,
})

-- LSP server configurations using vim.lsp.config (Neovim 0.11+)
vim.lsp.config('pyright', {
    capabilities = capabilities,
})

vim.lsp.config('ts_ls', {
    capabilities = capabilities,
})

vim.lsp.config('kotlin_language_server', {
    capabilities = capabilities,
    root_markers = { 'settings.gradle', 'settings.gradle.kts', 'build.gradle', '.git' },
    settings = {
        kotlin = {
            compiler = { jvm = { target = '17' } },
        }
    }
})

vim.lsp.config('svelte', {
    capabilities = capabilities,
    root_markers = { 'svelte.config.js', 'svelte.config.ts', 'package.json', '.git' },
})

-- Enable LSP servers
vim.lsp.enable('pyright')
vim.lsp.enable('ts_ls')
vim.lsp.enable('kotlin_language_server')
vim.lsp.enable('svelte')

return { servers = servers }

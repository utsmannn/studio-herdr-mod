-- nvim-treesitter `main` branch (full rewrite, needs Neovim 0.12+ and tree-sitter-cli).
-- The old `nvim-treesitter.configs` module no longer exists: parsers are
-- installed with install(), highlighting is started per buffer below.
local ok, ts = pcall(require, 'nvim-treesitter')
if not ok then return {} end

-- Parsers Studio's install.sh builds (studio/prepare.lua); add more with :TSInstall <lang>.
-- Not installed at every start: a broken compiler would print errors each time.
local langs = {
    'typescript', 'tsx', 'javascript', 'kotlin', 'python', 'lua', 'java', 'xml',
    'svelte', 'html', 'css', 'json', 'yaml', 'toml', 'bash',
    'markdown', 'markdown_inline', 'vim', 'vimdoc', 'diff', 'gitcommit',
}

vim.api.nvim_create_autocmd('FileType', {
    group = vim.api.nvim_create_augroup('UserTreesitter', { clear = true }),
    callback = function(args)
        -- Fails quietly for filetypes without an installed parser; regex syntax stays.
        pcall(vim.treesitter.start, args.buf)
    end,
})

return { langs = langs }

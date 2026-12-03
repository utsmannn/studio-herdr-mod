local ok, toggleterm = pcall(require, 'toggleterm')
if not ok then return end

toggleterm.setup({
    size = function(term)
        if term.direction == 'horizontal' then
            return 15
        elseif term.direction == 'vertical' then
            return vim.o.columns * 0.4
        end
    end,
    open_mapping = '<C-\\>',
    direction = 'float',
    float_opts = {
        border = 'rounded',
    },
    shade_terminals = true,
})

-- Keymaps
local map = vim.keymap.set
local opts = { noremap = true, silent = true }

map('n', '<leader>tf', '<cmd>ToggleTerm direction=float<cr>', opts)
map('n', '<leader>th', '<cmd>ToggleTerm direction=horizontal<cr>', opts)
map('n', '<leader>tv', '<cmd>ToggleTerm direction=vertical<cr>', opts)

-- Terminal mode escape, per terminal buffer. Not global: lazygit needs its own
-- Esc, and a global `jk` would stall every `j` (lazygit's "down") for timeoutlen.
vim.api.nvim_create_autocmd('TermOpen', {
    group = vim.api.nvim_create_augroup('UserTermKeys', { clear = true }),
    callback = function(args)
        if vim.api.nvim_buf_get_name(args.buf):find('lazygit') then return end
        local o = { buffer = args.buf, silent = true }
        map('t', '<Esc>', [[<C-\><C-n>]], o)
        map('t', 'jk', [[<C-\><C-n>]], o)
    end,
})

-- Lazygit in a floating window: Space g g (q in lazygit closes it)
if vim.fn.executable('lazygit') == 1 then
    local Terminal = require('toggleterm.terminal').Terminal
    local lazygit = Terminal:new({
        cmd = 'lazygit',
        hidden = true,
        direction = 'float',
        float_opts = { border = 'rounded', width = function() return math.floor(vim.o.columns * 0.95) end,
                       height = function() return math.floor(vim.o.lines * 0.9) end },
        on_open = function(term) vim.cmd('startinsert!') end,
        -- Refresh buffers and gitsigns after commits/checkouts made in lazygit
        on_exit = function() vim.cmd('silent! checktime') end,
    })
    map('n', '<leader>gg', function() lazygit:toggle() end, { silent = true, desc = 'Lazygit' })
end

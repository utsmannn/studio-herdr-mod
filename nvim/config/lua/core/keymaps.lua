local map = vim.keymap.set
local opts = { noremap = true, silent = true }

-- Neo-tree (File Explorer)
-- Ctrl+E (E = Explorer). Not Ctrl+M: without the Kitty keyboard protocol
-- (e.g. inside tmux) Ctrl+M is the same key as Enter.
map('n', '<C-e>', '<cmd>Neotree toggle<cr>', opts)
map('n', '<leader>e', '<cmd>Neotree reveal<cr>', opts)

-- Telescope
map('n', '<C-p>', '<cmd>Telescope find_files<cr>', opts)

-- Duplicate line
map('n', '<C-d>', ':t.<CR>', opts)
map('v', '<C-d>', ":t'><CR>gv", opts)

-- Select all
map('n', '<C-a>', ':keepjumps normal! ggVG<CR>', opts)

-- Move line up/down (Normal mode)
map('n', '<A-j>', ':m .+1<CR>==', opts)
map('n', '<A-k>', ':m .-2<CR>==', opts)

-- Move line up/down (Insert mode)
map('i', '<A-j>', '<Esc>:m .+1<CR>==gi', opts)
map('i', '<A-k>', '<Esc>:m .-2<CR>==gi', opts)

-- Move selection up/down (Visual mode)
map('v', '<A-j>', ":m '>+1<CR>gv=gv", opts)
map('v', '<A-k>', ":m '<-2<CR>gv=gv", opts)

-- Save file: Ctrl+S, and Cmd+S (<D-s>) where the terminal passes Cmd
-- through the Kitty keyboard protocol (Ghostty, Herdr, kitty, WezTerm)
for _, key in ipairs({ '<C-s>', '<D-s>' }) do
    map('n', key, '<cmd>write<CR>', opts)
    map('i', key, '<cmd>write<CR>', opts)
    map('v', key, '<Esc><cmd>write<CR>', opts)
end

-- Telescope grep (search in project)
map('n', '<C-f>', '<cmd>Telescope live_grep<cr>', opts)

-- Half-page scroll handled by neoscroll plugin (plugins/neoscroll.lua)

-- Split navigation
map('n', '<C-h>', '<C-w>h', opts)
map('n', '<C-l>', '<C-w>l', opts)

-- Quick escape
map('i', 'jk', '<Esc>', opts)

-- Clear search highlight
map('n', '<Esc>', ':nohlsearch<CR>', opts)

-- Diffview (Git diff)
map('n', '<leader>gd', '<cmd>DiffviewOpen<cr>', opts)
map('n', '<leader>gh', '<cmd>DiffviewFileHistory %<cr>', opts)
map('n', '<leader>gc', '<cmd>DiffviewClose<cr>', opts)

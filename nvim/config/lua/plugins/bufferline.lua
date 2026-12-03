local ok, bufferline = pcall(require, 'bufferline')
if not ok then return end

bufferline.setup({
    options = {
        mode = 'buffers',
        numbers = 'ordinal',
        close_command = 'bdelete! %d',
        indicator = {
            style = 'underline',
        },
        diagnostics = 'nvim_lsp',
        show_buffer_close_icons = false,
        show_close_icon = false,
        separator_style = 'thin',
        offsets = {
            {
                filetype = 'neo-tree',
                text = 'File Explorer',
                highlight = 'Directory',
                separator = true,
            }
        },
    },
})

-- Keymaps for buffer navigation
local map = vim.keymap.set
local opts = { noremap = true, silent = true }

map('n', '<Tab>', '<cmd>BufferLineCycleNext<cr>', opts)
map('n', '<S-Tab>', '<cmd>BufferLineCyclePrev<cr>', opts)
map('n', '<leader>1', '<cmd>BufferLineGoToBuffer 1<cr>', opts)
map('n', '<leader>2', '<cmd>BufferLineGoToBuffer 2<cr>', opts)
map('n', '<leader>3', '<cmd>BufferLineGoToBuffer 3<cr>', opts)
map('n', '<leader>4', '<cmd>BufferLineGoToBuffer 4<cr>', opts)
map('n', '<leader>5', '<cmd>BufferLineGoToBuffer 5<cr>', opts)
map('n', '<leader>x', '<cmd>bdelete<cr>', opts)

local ok, telescope = pcall(require, 'telescope')
if not ok then return end

-- Patch telescope's internal treesitter usage to prevent ft_to_lang error
local ts_utils_ok, ts_utils = pcall(require, 'telescope.previewers.utils')
if ts_utils_ok and ts_utils.ts_highlighter then
    local original_ts_highlighter = ts_utils.ts_highlighter
    ts_utils.ts_highlighter = function(bufnr, ft)
        -- Fallback: use vim regex highlighting if treesitter fails
        pcall(function()
            vim.api.nvim_buf_set_option(bufnr, 'syntax', ft)
        end)
    end
end

local previewers = require('telescope.previewers')

telescope.setup({
    defaults = {
        layout_strategy = 'horizontal',
        layout_config = {
            width = 0.95,
            preview_width = 0.5,
        },
        path_display = { 'smart' },
        -- Use vim syntax highlighting instead of treesitter
        file_previewer = previewers.vim_buffer_cat.new,
        grep_previewer = previewers.vim_buffer_vimgrep.new,
        qflist_previewer = previewers.vim_buffer_qflist.new,
    },
    pickers = {
        find_files = {
            hidden = true,
        },
    },
})

local ok, lualine = pcall(require, 'lualine')
if not ok then return end

lualine.setup({
    options = {
        -- 'auto': the colorscheme's own lualine theme (gruvbox, or studio inside Herdr)
        theme = 'auto',
        component_separators = { left = '|', right = '|' },
        section_separators = { left = '', right = '' },
    },
    sections = {
        lualine_a = { 'mode' },
        lualine_b = { 'branch', 'diff', 'diagnostics' },
        lualine_c = { 'filename' },
        lualine_x = { 'encoding', 'fileformat', 'filetype' },
        lualine_y = { 'progress' },
        lualine_z = { 'location' }
    },
})

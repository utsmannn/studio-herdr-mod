-- Inside Herdr (HC_TERMINAL_ID is set), switch to the Studio colorscheme when its
-- colors file exists. Opt out with `vim.g.studio_theme = false` in init.lua;
-- `vim.g.studio_theme = true` uses it outside Herdr too. `:colorscheme studio` works anytime.
if vim.g.loaded_studio_theme then return end
vim.g.loaded_studio_theme = 1

local want = vim.g.studio_theme
if want == false or want == 0 then return end
if (want == true or want == 1 or vim.env.HC_TERMINAL_ID) and require('studio_theme').available() then
    vim.cmd.colorscheme('studio')
end

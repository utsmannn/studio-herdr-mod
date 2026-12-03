-- Run by Studio's install.sh, headless, after the plugins are in:
--   NVIM_APPNAME=herdr-studio nvim --headless "+lua require('studio.prepare')()" +qa
-- Installs the rest up front, so the Neovim Studio opens prints no install output:
-- tree-sitter parsers (plugins/treesitter.lua's list, built with tree-sitter-cli)
-- and the language servers plugins/lsp.lua enables (MasonInstall blocks headless).
return function()
    local ok_ts, ts = pcall(require, 'nvim-treesitter')
    local langs = (package.loaded['plugins.treesitter'] or {}).langs
    if ok_ts and type(langs) == 'table' then
        pcall(function() ts.install(langs):wait(600000) end)
    end

    local ok_reg, registry = pcall(require, 'mason-registry')
    local servers = (package.loaded['plugins.lsp'] or {}).servers
    if not ok_reg or type(servers) ~= 'table' then return end
    -- An install cut short (Neovim closed while Mason worked) leaves links in mason/bin
    -- to nothing, and installing that package again fails with "already linked".
    local bin = vim.fn.stdpath('data') .. '/mason/bin'
    for _, f in ipairs(vim.fn.glob(bin .. '/*', true, true)) do
        if vim.fn.getftype(f) == 'link' and vim.fn.filereadable(f) == 0 and vim.fn.isdirectory(f) == 0 then os.remove(f) end
    end
    pcall(registry.refresh)
    local ok_map, map = pcall(function() return require('mason-lspconfig').get_mappings().lspconfig_to_package end)
    if not ok_map or type(map) ~= 'table' then map = {} end
    local missing = {}
    for _, server in ipairs(servers) do
        local name = map[server] or server
        if not registry.is_installed(name) then missing[#missing + 1] = name end
    end
    if #missing > 0 then vim.cmd('MasonInstall ' .. table.concat(missing, ' ')) end
end

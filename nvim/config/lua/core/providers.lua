local g = vim.g
local fn = vim.fn

-- Python provider
if fn.filereadable(fn.expand('~/.venv/bin/python3')) == 1 then
    g.python3_host_prog = fn.expand('~/.venv/bin/python3')
else
    g.python3_host_prog = fn.exepath('python3')
end

-- Disable unused providers
g.loaded_node_provider = 0
g.loaded_perl_provider = 0
g.loaded_ruby_provider = 0

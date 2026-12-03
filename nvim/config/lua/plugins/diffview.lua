local status, diffview = pcall(require, 'diffview')
if not status then return end

diffview.setup({
  enhanced_diff_hl = true, -- See ':h diffview-config-enhanced_diff_hl'
  keymaps = {
    view = {
      -- The `view` bindings are active in the diff buffers, only when the current
      -- tabpage is a Diffview.
      ["q"] = "<Cmd>DiffviewClose<CR>",
    },
    file_panel = {
      ["q"] = "<Cmd>DiffviewClose<CR>",
    },
  },
})

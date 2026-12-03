local ok, neotree = pcall(require, 'neo-tree')
if not ok then return end

neotree.setup({
    close_if_last_window = true,
    popup_border_style = 'rounded',
    enable_git_status = true,
    enable_diagnostics = true,

    -- Auto-follow current file
    filesystem = {
        follow_current_file = {
            enabled = true,
            leave_dirs_open = true,
        },
        use_libuv_file_watcher = true,
        filtered_items = {
            hide_dotfiles = false,
            hide_gitignored = false,
        },
    },

    -- Window settings
    window = {
        position = 'left',
        width = 35,
        mappings = {
            ['<space>'] = 'none',
        },
    },

    -- Universal ASCII/Unicode icons (works with any font)
    default_component_configs = {
        icon = {
            folder_closed = '>',
            folder_open = 'v',
            folder_empty = '>',
            default = '*',
        },
        git_status = {
            symbols = {
                added     = '+',
                modified  = '~',
                deleted   = 'x',
                renamed   = 'r',
                untracked = '?',
                ignored   = '-',
                unstaged  = 'u',
                staged    = 's',
                conflict  = '!',
            },
        },
        name = {
            use_git_status_colors = true,
        },
    },

    -- Event handlers
    event_handlers = {
        {
            event = 'file_opened',
            handler = function()
                -- Auto close neo-tree when file is opened (optional)
                -- require('neo-tree.command').execute({ action = 'close' })
            end
        },
    },
})

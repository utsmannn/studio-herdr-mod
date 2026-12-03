if not require('studio_theme').apply() then
    error('studio: no theme colors in ' .. require('studio_theme').file() .. ' (open Herdr with the Studio layout once)')
end

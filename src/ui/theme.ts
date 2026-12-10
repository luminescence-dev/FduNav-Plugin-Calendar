import type {Theme} from '../../vendor/shared/accounts'

export function applyTheme(theme: Theme) {
    document.documentElement.dataset.theme = theme
}

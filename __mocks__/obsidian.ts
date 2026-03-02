export const addIcon = jest.fn()
export const PluginSettingTab = jest.fn()
export const requestUrl = jest.fn(() => {
    return { status: 200, json: {} }
})
export class Plugin {
    app: any = {}
    loadData() { return Promise.resolve({}) }
    saveData() { return Promise.resolve() }
    addCommand() {}
    addSettingTab() {}
    registerMarkdownCodeBlockProcessor() {}
    registerEditorSuggest() {}
    registerEvent() {}
    registerMarkdownPostProcessor() {}
    registerEditorExtension() {}
}
export class EditorSuggest {
    constructor() {}
    onTrigger(): any { return null }
    getSuggestions(): any[] { return [] }
    renderSuggestion(): void {}
    selectSuggestion(): void {}
}
export class Notice {
    constructor() {}
}
export class TFile {}
export class Modal {
    constructor() {}
    open() {}
    close() {}
    onOpen() {}
    onClose() {}
}
export class Setting {
    setName() { return this }
    setDesc() { return this }
    addText() { return this }
    addToggle() { return this }
    addDropdown() { return this }
    addButton() { return this }
    addTextArea() { return this }
    setClass() { return this }
}
export const MarkdownView = jest.fn()
export const Editor = jest.fn()
export const App = jest.fn()
export const setIcon = jest.fn()
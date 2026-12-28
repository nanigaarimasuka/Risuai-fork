import { get } from 'svelte/store'
import { DBState, selectedCharID } from '../stores.svelte'
import { parseKeyValue } from '../util'
import { getCurrentCharacter, getCurrentChat } from '../storage/database.svelte'

const maxParsedDefaults = 8
const parsedDefaults = new Map<string, Map<string, string>>()

/**
 * The default variables written in a text, by name; the first of a name counts.
 *
 * Kept by the text itself, as drawing one message can look up hundreds of
 * variables and the text only changes when the user edits it.
 */
function getDefaultVariables(text:string): Map<string, string> {
    let variables = parsedDefaults.get(text)
    if(!variables){
        variables = new Map()
        for(const [name, value] of parseKeyValue(text)){
            if(!variables.has(name)){
                variables.set(name, value)
            }
        }
        if(parsedDefaults.size >= maxParsedDefaults){
            parsedDefaults.delete(parsedDefaults.keys().next().value)
        }
        parsedDefaults.set(text, variables)
    }
    return variables
}

/** The value a variable starts with: from the character, else from the prompt preset. */
export function getDefaultVariable(char: { defaultVariables?: string }, key:string): string | undefined {
    return getDefaultVariables(char.defaultVariables).get(key)
        ?? getDefaultVariables(DBState.db.templateDefaultVariables).get(key)
}

export function getChatVar(key:string): string {
    const selectedChar = get(selectedCharID)
    const char = DBState.db.characters[selectedChar]
    if(!char){
        return 'null'
    }
    const chat = char.chats[char.chatPage]
    chat.scriptstate ??= {}
    const state = (chat.scriptstate['$' + key])
    if(state === undefined || state === null){
        return getDefaultVariable(char, key) ?? 'null'
    }
    return state.toString()
}

export function setChatVar(key:string, value:string): boolean {
    const selectedChar = get(selectedCharID)
    const chat = DBState.db.characters[selectedChar].chats[DBState.db.characters[selectedChar].chatPage]
    chat.scriptstate ??= {}

    const stateKey = '$' + key
    if(chat.scriptstate[stateKey] === value){
        return false
    }

    chat.scriptstate[stateKey] = value
    return true
}

export function getGLChatVar(key:string): string {
    const chat = getCurrentChat()
    return chat?.GLGlobalVariables?.[key]
}

export function setGLChatVar(key:string, value:string) {
    console.log('setGLChatVar', key, value)
    const chat = getCurrentChat()
    if(chat){
        console.log('setGLChatVar', key, value, chat.GLGlobalVariables)
        chat.GLGlobalVariables ??= {}
        chat.GLGlobalVariables[key] = value
    }
}

export function getGlobalChatVar(key:string): string {
    const vt = getGLChatVar(key)
    if(vt !== 'null' && vt){
        return vt
    }
    return DBState.db.globalChatVariables[key] ?? 'null'
}

export function setGlobalChatVar(key:string, value:string) {
    if(getCurrentChat()?.useLocallySetGlobalVariables){
        setGLChatVar(key, value)
        return
    }
    else if(getGLChatVar(key) !== undefined){
        delete getCurrentChat().GLGlobalVariables[key]
    }
    DBState.db.globalChatVariables[key] = value
}

export function isLocallyHandledGlobalChatVar(key:string): boolean {
    return !!getGLChatVar(key)
}

export function removeLocallyHandledGlobalChatVar(key:string): boolean {
    if(getGLChatVar(key) !== undefined){
        delete getCurrentChat().GLGlobalVariables[key]
        return true
    }
    return false
}
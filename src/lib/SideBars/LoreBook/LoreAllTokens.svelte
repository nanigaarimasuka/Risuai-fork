<script lang="ts">
    import { language } from "../../../lang";
    import { getModuleLorebooks } from "src/ts/process/modules";
    import { DBState, selectedCharID } from "src/ts/stores.svelte";
    import LoreTokenTotal from "./LoreTokenTotal.svelte";

    let owner = $derived(DBState.db.characters[$selectedCharID])
    // The lorebooks that a request reads: see loadLoreBookV3Prompt.
    let books = $derived([...owner.globalLore ?? [], ...owner.chats[owner.chatPage].localLore ?? [], ...getModuleLorebooks()])
</script>

<span class="align-middle text-sm font-normal text-textcolor2" title={language.loreAllTokens}>
    {#key `${owner.chaId} ${owner.chats[owner.chatPage].id}`}
        <LoreTokenTotal {books} />
    {/key}
</span>

<script lang="ts">
    import { language } from "../../../lang";
    import { countLoreTokens } from "src/ts/gui/loreTokenCount";
    import type { loreBook } from "src/ts/storage/database.svelte";

    let { books }: { books: loreBook[] } = $props();

    let tokens = $state<number | null>(null)
    let counted = false
    $effect(() => {
        // Folders and links to entries of the character have no text of their own.
        const texts = books.filter((book) => book.mode !== 'folder' && book.mode !== 'child').map((book) => book.content ?? '')
        const isFirst = !counted
        counted = true
        return countLoreTokens(texts, isFirst, (count) => { tokens = count })
    })
</script>

{tokens?.toLocaleString() ?? '…'} {language.tokens}

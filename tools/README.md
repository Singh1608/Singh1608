# Tools

`trace_employers.mjs` finds which job board an employer uses by starting from
offers it posted on justjoin.it and walking from its website to its careers
page. It needs open internet access and writes to a git-ignored `.work/`
folder. Try what it finds with `pipeline probe --candidates` before adding it to
`src/boards.js`.

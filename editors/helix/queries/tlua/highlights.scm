; inherits: luau

; Baba captures these terminals contextually. The Luau fallback grammar needs
; unconditional captures because typed syntax can put tree-sitter in recovery.
[
  "break"
  "do"
  "else"
  "elseif"
  "end"
  "export"
  "for"
  "function"
  "if"
  "in"
  "local"
  "repeat"
  "return"
  "then"
  "type"
  "until"
  "while"
] @keyword

[
  "and"
  "not"
  "or"
] @keyword.operator

((name) @type.builtin
  (#any-of? @type.builtin
    "any" "unknown" "never" "void"
    "nil" "boolean" "number" "string" "table" "thread" "userdata"))

((name) @keyword.storage.type
  (#any-of? @keyword.storage.type
    "type" "declare" "const" "export" "import" "extends" "goto" "from"))

((name) @keyword.operator
  (#any-of? @keyword.operator "as" "is"))

((name) @function.builtin
  (#any-of? @function.builtin
    "assert" "ipairs" "pairs" "print" "require" "select" "type"))

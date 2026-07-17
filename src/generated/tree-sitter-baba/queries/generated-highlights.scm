(COMMENT) @comment
(LONG_STRING) @string
(type_declaration "type" @keyword)
(type_declaration "export" @keyword)
(import_type_declaration "import" @keyword)
(import_type_declaration "type" @keyword)
(ambient_declaration "declare" @keyword)
"#" @operator
"%" @operator
"&" @operator
"(" @punctuation.bracket
")" @punctuation.bracket
"*" @operator
"+" @operator
"," @punctuation.delimiter
"-" @operator
"." @punctuation.delimiter
".." @operator
"..." @operator
"/" @operator
"//" @operator
":" @punctuation.delimiter
"::" @operator
";" @punctuation.delimiter
"<" @operator
"<<" @operator
"<=" @operator
"=" @operator
"==" @operator
"=>" @operator
">" @operator
">=" @operator
">>" @operator
"[" @punctuation.bracket
"]" @punctuation.bracket
"^" @operator
"{" @punctuation.bracket
"|" @operator
"}" @punctuation.bracket
"~" @operator
"~=" @operator
(ambient_declaration "const" @keyword)
(ambient_declaration "function" @keyword)
(and_expression "and" @keyword)
(atomic_expression "false" @keyword)
(atomic_expression "function" @keyword)
(atomic_expression "nil" @keyword)
(atomic_expression "true" @keyword)
(expression "as" @keyword)
(for_statement "do" @keyword)
(for_statement "end" @keyword)
(for_statement "for" @keyword)
(for_statement "in" @keyword)
(function_body "end" @keyword)
(generic_parameter "extends" @keyword)
(if_statement "else" @keyword)
(if_statement "elseif" @keyword)
(if_statement "end" @keyword)
(if_statement "if" @keyword)
(if_statement "then" @keyword)
(import_type_declaration "from" @keyword)
(import_type "as" @keyword)
(or_expression "or" @keyword)
(primary_type "false" @keyword)
(primary_type "nil" @keyword)
(primary_type "true" @keyword)
(return_annotation "is" @keyword)
(return_statement "return" @keyword)
(statement "break" @keyword)
(statement "do" @keyword)
(statement "end" @keyword)
(statement "function" @keyword)
(statement "goto" @keyword)
(statement "local" @keyword)
(statement "repeat" @keyword)
(statement "until" @keyword)
(statement "while" @keyword)
(unary_expression "not" @keyword)
(string_literal) @string
(label) @label
(field_list) @variable.other.member
(field) @variable.other.member
(type_declaration) @type
(import_type_declaration) @type
(import_type_list) @type
(import_type) @type
(type_arguments) @type
(type_annotation) @type
(type_expression) @type
(union_type) @type
(intersection_type) @type
(optional_type) @type
(postfix_type) @type
(primary_type) @type
(tuple_or_function_type) @type
(function_type_parameters) @type
(function_type_parameter) @type
(type_list) @type
(object_type) @type
(object_member) @variable.other.member
(NUMBER) @number
(STRING) @string
(LONG_STRING) @string
(COMMENT) @comment

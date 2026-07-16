#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <tree_sitter/parser.h>

enum TokenType {
  LONG_STRING,
  COMMENT,
};

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool scan_long_bracket(TSLexer *lexer) {
  if (lexer->lookahead != '[') return false;
  advance(lexer);

  unsigned opening_level = 0;
  while (lexer->lookahead == '=') {
    opening_level++;
    advance(lexer);
  }
  if (lexer->lookahead != '[') return false;
  advance(lexer);

  while (lexer->lookahead != 0) {
    if (lexer->lookahead != ']') {
      advance(lexer);
      continue;
    }

    advance(lexer);
    unsigned closing_level = 0;
    while (lexer->lookahead == '=') {
      closing_level++;
      advance(lexer);
    }
    if (closing_level == opening_level && lexer->lookahead == ']') {
      advance(lexer);
      lexer->mark_end(lexer);
      return true;
    }
  }
  return false;
}

static bool scan_comment(TSLexer *lexer) {
  if (lexer->lookahead != '-') return false;
  advance(lexer);
  if (lexer->lookahead != '-') return false;
  advance(lexer);

  if (lexer->lookahead == '[' && scan_long_bracket(lexer)) return true;
  while (
    lexer->lookahead != 0 && lexer->lookahead != '\n' &&
    lexer->lookahead != '\r'
  ) {
    advance(lexer);
  }
  lexer->mark_end(lexer);
  return true;
}

void *tree_sitter_tablua_external_scanner_create(void) {
  return NULL;
}

void tree_sitter_tablua_external_scanner_destroy(void *payload) {
  (void)payload;
}

unsigned tree_sitter_tablua_external_scanner_serialize(
  void *payload,
  char *buffer
) {
  (void)payload;
  (void)buffer;
  return 0;
}

void tree_sitter_tablua_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  (void)payload;
  (void)buffer;
  (void)length;
}

bool tree_sitter_tablua_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid_symbols
) {
  (void)payload;
  if (valid_symbols[COMMENT] && lexer->lookahead == '-') {
    lexer->result_symbol = COMMENT;
    return scan_comment(lexer);
  }
  if (valid_symbols[LONG_STRING] && lexer->lookahead == '[') {
    lexer->result_symbol = LONG_STRING;
    return scan_long_bracket(lexer);
  }
  return false;
}

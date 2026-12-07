package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

class JournalFileTest {

	@Test
	void parsesInlineLists() {
		var p = JournalFile.parse("---\nmood: 4\nenergy: 3\ntags: [praca, sport]\ngratitude: [kawa, spacer, rozmowa]\n---\nTreść\n");
		assertThat(p.mood()).isEqualTo(4);
		assertThat(p.energy()).isEqualTo(3);
		assertThat(p.tags()).containsExactly("praca", "sport");
		assertThat(p.gratitude()).containsExactly("kawa", "spacer", "rozmowa");
		assertThat(p.body()).isEqualTo("Treść\n");
	}

	@Test
	void parsesBlockListsAndQuotes() {
		var p = JournalFile.parse("---\ntags:\n  - praca\n  - \"a, b\"\ngratitude:\n- kawa\n- '#x'\n---\nx");
		assertThat(p.tags()).containsExactly("praca", "a, b");
		assertThat(p.gratitude()).containsExactly("kawa", "x");
	}

	@Test
	void invalidValuesBecomeNull() {
		var p = JournalFile.parse("---\nmood: nope\nenergy: 9\ntags: \n---\nbody");
		assertThat(p.mood()).isNull();
		assertThat(p.energy()).isNull();
		assertThat(p.tags()).isEmpty();
		assertThat(p.gratitude()).isEmpty();
	}

	@Test
	void noFrontmatterKeepsWholeText() {
		var p = JournalFile.parse("# Dzień\nbez frontmattera");
		assertThat(p.mood()).isNull();
		assertThat(p.body()).isEqualTo("# Dzień\nbez frontmattera");
		assertThat(JournalFile.parse("---\nmood: 3\nbrak zamknięcia").body()).contains("brak zamknięcia");
		assertThat(JournalFile.parse(null).body()).isEmpty();
	}

	@Test
	void handlesCrlf() {
		var p = JournalFile.parse("---\r\nmood: 2\r\ntags: [a]\r\n---\r\nciało");
		assertThat(p.mood()).isEqualTo(2);
		assertThat(p.tags()).containsExactly("a");
		assertThat(p.body()).isEqualTo("ciało");
	}

	@Test
	void unknownKeysSurviveRoundTrip() {
		String src = "---\nmood: 4\naliases:\n  - dzień\n  - day\ncreated: 2026-12-01\n---\nBody\n";
		var p = JournalFile.parse(src);
		assertThat(p.extraLines()).containsExactly("aliases:", "  - dzień", "  - day", "created: 2026-12-01");
		String out = JournalFile.serialize(5, null, List.of("x y", "a,b"), List.of(), p.extraLines(), p.body());
		assertThat(out).isEqualTo("---\nmood: 5\ntags: [x y, \"a,b\"]\naliases:\n  - dzień\n  - day\ncreated: 2026-12-01\n---\nBody\n");
		var again = JournalFile.parse(out);
		assertThat(again.tags()).containsExactly("x y", "a,b");
		assertThat(again.extraLines()).isEqualTo(p.extraLines());
	}

	@Test
	void emptyMetaWritesPlainBody() {
		assertThat(JournalFile.serialize(null, null, List.of(), null, List.of(), "tekst")).isEqualTo("tekst");
	}

	@Test
	void excerptStripsMarkdown() {
		String e = JournalService.excerpt("# Tytuł\n\n**Dziś** było [[Plan|dobrze]] i [link](http://x) `kod`\n- punkt");
		assertThat(e).isEqualTo("Tytuł Dziś było dobrze i link kod punkt");
		assertThat(JournalService.excerpt("a".repeat(300))).hasSize(141).endsWith("…");
		assertThat(JournalService.wordCount("Jeden dwa — trzy\n\n- cztery")).isEqualTo(4);
	}
}

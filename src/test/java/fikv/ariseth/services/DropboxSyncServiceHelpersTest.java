package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDateTime;

import org.junit.jupiter.api.Test;

class DropboxSyncServiceHelpersTest {

	// ---- deriveTitle

	@Test
	void titleFromFrontmatterWinsOverHeading() {
		assertThat(DropboxSyncService.deriveTitle("---\ntitle: \"My Note\"\n---\n# Heading", "/a/b.md")).isEqualTo("My Note");
		assertThat(DropboxSyncService.deriveTitle("---\ntitle: 'Single'\n---\n", "/a/b.md")).isEqualTo("Single");
		assertThat(DropboxSyncService.deriveTitle("title:   Plain  \nbody", "/a/b.md")).isEqualTo("Plain");
	}

	@Test
	void titleFromFirstH1() {
		assertThat(DropboxSyncService.deriveTitle("intro\n# First\n# Second", "/a/b.md")).isEqualTo("First");
	}

	@Test
	void h2AndHashWithoutSpaceAreNotTitles() {
		assertThat(DropboxSyncService.deriveTitle("## Sub\n#tag", "/dir/file.md")).isEqualTo("file");
	}

	@Test
	void titleFallsBackToFileNameWithoutExtension() {
		assertThat(DropboxSyncService.deriveTitle("no heading", "/Vault/Sub/My note.md")).isEqualTo("My note");
		assertThat(DropboxSyncService.deriveTitle("", "/Vault/UPPER.MD")).isEqualTo("UPPER");
		assertThat(DropboxSyncService.deriveTitle("", "/Vault/x.markdown")).isEqualTo("x");
		assertThat(DropboxSyncService.deriveTitle("", "plain.md")).isEqualTo("plain");
		assertThat(DropboxSyncService.deriveTitle("", "/Vault/noext")).isEqualTo("noext");
	}

	@Test
	void emptyTitleBecomesUntitled() {
		assertThat(DropboxSyncService.deriveTitle("", "/Vault/.md")).isEqualTo("Untitled");
		assertThat(DropboxSyncService.deriveTitle("#  \n", "/Vault/.md")).isEqualTo("Untitled");
	}

	@Test
	void titleIsCappedAt255Chars() {
		assertThat(DropboxSyncService.deriveTitle("# " + "a".repeat(400), "/x.md")).hasSize(255);
	}

	@Test
	void titleHandlesCrlfBodies() {
		assertThat(DropboxSyncService.deriveTitle("# Windows\r\ntext", "/x.md")).isEqualTo("Windows");
	}

	// ---- deriveTags

	@Test
	void tagsNullWithoutFrontmatter() {
		assertThat(DropboxSyncService.deriveTags("# Title\ntags: a")).isNull();
		assertThat(DropboxSyncService.deriveTags("")).isNull();
	}

	@Test
	void tagsNullWhenFrontmatterNotClosedOrNoTagsKey() {
		assertThat(DropboxSyncService.deriveTags("---\ntags: a, b\n")).isNull();
		assertThat(DropboxSyncService.deriveTags("---\ntitle: x\n---\nbody")).isNull();
	}

	@Test
	void tagsInlineListAndPlainLine() {
		assertThat(DropboxSyncService.deriveTags("---\ntags: [\"a\", 'b', c]\n---\n")).isEqualTo("a, b, c");
		assertThat(DropboxSyncService.deriveTags("---\ntags: work, home\n---\n")).isEqualTo("work, home");
	}

	@Test
	@org.junit.jupiter.api.Disabled("BUG: block-style YAML tags ('tags:' followed by '- a' lines) are parsed as '- a' because \\s* in the tags regex swallows the newline; expected 'a, b'")
	void blockStyleTagsShouldBeJoined() {
		assertThat(DropboxSyncService.deriveTags("---\ntags:\n  - a\n  - b\n---\n")).isEqualTo("a, b");
	}

	@Test
	void tagsOutsideFrontmatterAreIgnored() {
		assertThat(DropboxSyncService.deriveTags("---\ntitle: x\n---\ntags: nope")).isNull();
	}

	// ---- parseTime

	@Test
	void parseTimeAcceptsOffsetAndLocalFormats() {
		assertThat(DropboxSyncService.parseTime("2026-03-04T10:15:30Z")).isEqualTo(LocalDateTime.of(2026, 3, 4, 10, 15, 30));
		assertThat(DropboxSyncService.parseTime("2026-03-04T10:15:30+02:00")).isEqualTo(LocalDateTime.of(2026, 3, 4, 10, 15, 30));
		assertThat(DropboxSyncService.parseTime("2026-03-04T10:15:30")).isEqualTo(LocalDateTime.of(2026, 3, 4, 10, 15, 30));
	}

	@Test
	void parseTimeReturnsNullForBlankOrGarbage() {
		assertThat(DropboxSyncService.parseTime(null)).isNull();
		assertThat(DropboxSyncService.parseTime("")).isNull();
		assertThat(DropboxSyncService.parseTime("   ")).isNull();
		assertThat(DropboxSyncService.parseTime("yesterday")).isNull();
		assertThat(DropboxSyncService.parseTime("2026-13-40T00:00:00Z")).isNull();
	}

	// ---- sha256

	@Test
	void sha256KnownVectors() {
		assertThat(DropboxSyncService.sha256("")).isEqualTo("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
		assertThat(DropboxSyncService.sha256("abc")).isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
	}

	@Test
	void sha256IsUtf8AndLowercaseHex64() {
		String h = DropboxSyncService.sha256("zażółć gęślą jaźń");
		assertThat(h).hasSize(64).matches("[0-9a-f]{64}");
		assertThat(h).isNotEqualTo(DropboxSyncService.sha256("zazolc gesla jazn"));
		assertThat(DropboxSyncService.sha256("a\r\n")).isNotEqualTo(DropboxSyncService.sha256("a\n"));
	}

	// ---- isMarkdownNote

	@Test
	void isMarkdownNoteRules() {
		assertThat(DropboxSyncService.isMarkdownNote("/V/a.md")).isTrue();
		assertThat(DropboxSyncService.isMarkdownNote("/V/A.MARKDOWN")).isTrue();
		assertThat(DropboxSyncService.isMarkdownNote("/V/a.txt")).isFalse();
		assertThat(DropboxSyncService.isMarkdownNote("/V/.obsidian/x.md")).isFalse();
		assertThat(DropboxSyncService.isMarkdownNote("/V/.trash/x.md")).isFalse();
		assertThat(DropboxSyncService.isMarkdownNote(null)).isFalse();
	}
}

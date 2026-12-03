package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class NoteEditServiceTest {

	@Test
	void cleanNameStripsExtensionAndRejectsPaths() {
		assertThat(NoteEditService.cleanName("  Plan dnia.md ")).isEqualTo("Plan dnia");
		assertThat(NoteEditService.cleanName("Zakupy")).isEqualTo("Zakupy");
		assertThatThrownBy(() -> NoteEditService.cleanName("a/b")).isInstanceOf(ResponseStatusException.class);
		assertThatThrownBy(() -> NoteEditService.cleanName("a\\b")).isInstanceOf(ResponseStatusException.class);
		assertThatThrownBy(() -> NoteEditService.cleanName(".md")).isInstanceOf(ResponseStatusException.class);
		assertThatThrownBy(() -> NoteEditService.cleanName(" ")).isInstanceOf(ResponseStatusException.class);
	}

	@Test
	void resolveFolderKeepsWritesInsideTheVault() {
		assertThat(NoteEditService.resolveFolder("", "/DropsyncFiles")).isEqualTo("/DropsyncFiles");
		assertThat(NoteEditService.resolveFolder("/DropsyncFiles/V1/", "/DropsyncFiles")).isEqualTo("/DropsyncFiles/V1");
		assertThat(NoteEditService.resolveFolder("/dropsyncfiles/V1", "/DropsyncFiles")).isEqualTo("/dropsyncfiles/V1");
		assertThat(NoteEditService.resolveFolder("/Anything", "")).isEqualTo("/Anything");
		assertThatThrownBy(() -> NoteEditService.resolveFolder("/Other", "/DropsyncFiles"))
				.isInstanceOf(ResponseStatusException.class);
		assertThatThrownBy(() -> NoteEditService.resolveFolder("/DropsyncFilesX", "/DropsyncFiles"))
				.isInstanceOf(ResponseStatusException.class);
		assertThatThrownBy(() -> NoteEditService.resolveFolder("/DropsyncFiles/../x", "/DropsyncFiles"))
				.isInstanceOf(ResponseStatusException.class);
	}
}

package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import fikv.ariseth.dtos.LinkedNoteResponse;
import fikv.ariseth.dtos.NoteSummaryResponse;
import fikv.ariseth.entities.Task;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.NoteLinkRepository;
import fikv.ariseth.repositories.NoteRepository;
import fikv.ariseth.repositories.TaskRepository;

@ExtendWith(MockitoExtension.class)
class NoteLinkServiceTest {

	@Mock
	private NoteLinkRepository links;
	@Mock
	private NoteRepository notes;
	@Mock
	private TaskRepository tasks;
	@Mock
	private CurrentUserService currentUserService;

	@InjectMocks
	private NoteLinkService service;

	private static NoteSummaryResponse note(long id, String path, String title) {
		return new NoteSummaryResponse(id, path, title, null, null, LocalDateTime.now());
	}

	@Test
	void autoDateMatchesOnlyExactDailyFileNames() {
		assertThat(NoteLinkService.autoDate("/DropsyncFiles/V1/Daily/2026-12-03.md")).isEqualTo(LocalDate.of(2026, 12, 3));
		assertThat(NoteLinkService.autoDate("2026-12-03.md")).isEqualTo(LocalDate.of(2026, 12, 3));
		assertThat(NoteLinkService.autoDate("/a/2026-12-03.MD")).isEqualTo(LocalDate.of(2026, 12, 3));
		assertThat(NoteLinkService.autoDate("/a/x2026-12-03.md")).isNull();
		assertThat(NoteLinkService.autoDate("/a/2026-12-03 notes.md")).isNull();
		assertThat(NoteLinkService.autoDate("/a/2026-12-03.md.bak")).isNull();
		assertThat(NoteLinkService.autoDate("/a/2026-13-45.md")).isNull();
		assertThat(NoteLinkService.autoDate("/2026-12-03/readme.md")).isNull();
		assertThat(NoteLinkService.autoDate(null)).isNull();
	}

	@Test
	void mergePutsAutoFirstMarksMissingAndDedupes() {
		NoteSummaryResponse daily = note(1, "/V/Daily/2026-12-03.md", "2026-12-03");
		NoteSummaryResponse plan = note(2, "/V/Plan.md", "Plan");
		List<LinkedNoteResponse> out = NoteLinkService.merge(
				List.of("/V/Plan.md", "/V/Gone.md", "/v/daily/2026-12-03.md"),
				List.of(daily),
				Map.of("/v/plan.md", plan)
		);
		assertThat(out).containsExactly(
				new LinkedNoteResponse(1L, "/V/Daily/2026-12-03.md", "2026-12-03", true, false),
				new LinkedNoteResponse(2L, "/V/Plan.md", "Plan", false, false),
				new LinkedNoteResponse(null, "/V/Gone.md", "Gone", false, true)
		);
	}

	@Test
	void taskNotesResolvesPathsAndReportsMissingNote() {
		User user = new User();
		user.setId(7L);
		when(currentUserService.requireUser()).thenReturn(user);
		when(tasks.findByIdForUser(5L, 7L)).thenReturn(Optional.of(new Task()));
		when(links.findPathsForTask(7L, 5L)).thenReturn(List.of("/V/Exists.md", "/V/Deleted.md"));
		when(notes.findSummariesByPathsLower(eq(7L), anyCollection()))
				.thenReturn(List.of(note(42, "/V/Exists.md", "Exists title")));

		List<LinkedNoteResponse> out = service.taskNotes(5L);

		assertThat(out).hasSize(2);
		assertThat(out.get(0)).isEqualTo(new LinkedNoteResponse(42L, "/V/Exists.md", "Exists title", false, false));
		assertThat(out.get(1).id()).isNull();
		assertThat(out.get(1).missing()).isTrue();
		assertThat(out.get(1).title()).isEqualTo("Deleted");
	}

	@Test
	void dayCountsMergesAutoAndManualPerDay() {
		User user = new User();
		user.setId(7L);
		when(currentUserService.requireUser()).thenReturn(user);
		LocalDate from = LocalDate.of(2026, 12, 1);
		LocalDate to = LocalDate.of(2026, 12, 31);
		when(notes.findDailyNotePathsBetween(7L, "2026-12-01", "2026-12-31"))
				.thenReturn(List.of("/V/Daily/2026-12-03.md"));
		when(links.findDayLinksBetween(7L, from, to)).thenReturn(List.of(
				new Object[] {LocalDate.of(2026, 12, 3), "/V/Plan.md"},
				new Object[] {LocalDate.of(2026, 12, 3), "/v/daily/2026-12-03.md"},
				new Object[] {LocalDate.of(2026, 12, 10), "/V/Other.md"}
		));

		assertThat(service.dayCounts(from, to)).containsExactly(
				Map.entry("2026-12-03", 2),
				Map.entry("2026-12-10", 1)
		);
	}
}

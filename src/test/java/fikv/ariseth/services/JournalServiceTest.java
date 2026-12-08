package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.JournalEntryRequest;
import fikv.ariseth.dtos.JournalEntryResponse;
import fikv.ariseth.dtos.JournalListItem;
import fikv.ariseth.dtos.JournalStatsResponse;
import fikv.ariseth.dtos.NoteCreateRequest;
import fikv.ariseth.dtos.NoteDetailResponse;
import fikv.ariseth.dtos.NoteUpdateRequest;
import fikv.ariseth.entities.DropboxConnection;
import fikv.ariseth.entities.Note;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DropboxConnectionRepository;
import fikv.ariseth.repositories.NoteRepository;

@ExtendWith(MockitoExtension.class)
class JournalServiceTest {

	@Mock private NoteRepository notes;
	@Mock private DropboxConnectionRepository connections;
	@Mock private NoteEditService editService;
	@Mock private CurrentUserService currentUserService;
	// save() reads inside a TransactionTemplate; a mock manager just runs the callback
	@Mock private org.springframework.transaction.PlatformTransactionManager txManager;

	@InjectMocks private JournalService service;

	private static final LocalDate DAY = LocalDate.of(2026, 5, 4);
	private User user;
	private DropboxConnection conn;

	@BeforeEach
	void setUp() {
		user = new User();
		user.setId(1L);
		conn = new DropboxConnection();
		conn.setRootPath("/Vault");
		lenient().when(currentUserService.requireUser()).thenReturn(user);
		lenient().when(connections.findByUserId(1L)).thenReturn(Optional.of(conn));
	}

	private static Note note(long id, String path, String body) {
		Note n = new Note();
		n.setId(id);
		n.setPath(path);
		n.setBody(body);
		n.setDropboxRev("rev" + id);
		return n;
	}

	private static NoteDetailResponse detail(long id, String body) {
		return new NoteDetailResponse(id, "p", "t", body, null, null, null, null, "newrev");
	}

	private static JournalEntryRequest req(Integer mood, Integer energy, String body, String baseRev) {
		return new JournalEntryRequest(mood, energy, List.of("a"), List.of(), body, baseRev);
	}

	// ---- path helpers

	@Test
	void folderPathTrimsTrailingSlashes() {
		assertThat(JournalService.folderPath("/Vault")).isEqualTo("/Vault/Dziennik");
		assertThat(JournalService.folderPath("/Vault///")).isEqualTo("/Vault/Dziennik");
		assertThat(JournalService.folderPath("")).isEqualTo("/Dziennik");
		assertThat(JournalService.folderPath(null)).isEqualTo("/Dziennik");
	}

	// ---- get

	@Test
	void getLooksUpLowercasedPathAndReturnsEmptyWhenMissing() {
		when(notes.findFullByPathLower(1L, "/vault/dziennik/2026-05-04.md")).thenReturn(List.of());

		JournalEntryResponse r = service.get(DAY);

		assertThat(r.date()).isEqualTo(DAY);
		assertThat(r.noteId()).isNull();
		assertThat(r.rev()).isNull();
		assertThat(r.body()).isEmpty();
		assertThat(r.tags()).isEmpty();
	}

	@Test
	void getParsesFrontmatterOfExistingEntry() {
		when(notes.findFullByPathLower(1L, "/vault/dziennik/2026-05-04.md"))
				.thenReturn(List.of(note(9, "/Vault/Dziennik/2026-05-04.md", "---\nmood: 4\nenergy: 2\n---\nHello")));

		JournalEntryResponse r = service.get(DAY);

		assertThat(r.noteId()).isEqualTo(9L);
		assertThat(r.rev()).isEqualTo("rev9");
		assertThat(r.mood()).isEqualTo(4);
		assertThat(r.energy()).isEqualTo(2);
		assertThat(r.body()).isEqualTo("Hello");
	}

	@Test
	void getWithRootWithTrailingSlashBuildsSamePath() {
		conn.setRootPath("/Vault/");
		when(notes.findFullByPathLower(1L, "/vault/dziennik/2026-05-04.md")).thenReturn(List.of());
		service.get(DAY);
		verify(notes).findFullByPathLower(1L, "/vault/dziennik/2026-05-04.md");
	}

	// ---- save

	@Test
	void saveWithoutConnectionThrowsVaultNotConnected() {
		when(connections.findByUserId(1L)).thenReturn(Optional.empty());

		assertThatThrownBy(() -> service.save(DAY, req(3, 3, "x", null)))
				.isInstanceOf(JournalVaultNotConnectedException.class)
				.hasMessage("vault_not_connected");
		verifyNoInteractions(editService);
	}

	@Test
	void saveRejectsNullBody() {
		assertThatThrownBy(() -> service.save(DAY, null))
				.isInstanceOfSatisfying(ResponseStatusException.class,
						e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
	}

	@Test
	void saveRejectsMoodAndEnergyOutOfRange() {
		for (int bad : new int[] {0, 6, -1, 100}) {
			assertThatThrownBy(() -> service.save(DAY, req(bad, null, "x", null)))
					.isInstanceOfSatisfying(ResponseStatusException.class,
							e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
			assertThatThrownBy(() -> service.save(DAY, req(null, bad, "x", null)))
					.isInstanceOfSatisfying(ResponseStatusException.class,
							e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
		}
		verifyNoInteractions(editService);
	}

	@Test
	void saveValidatesScaleBeforeCheckingConnection() {
		assertThatThrownBy(() -> service.save(DAY, req(9, null, "x", null)))
				.isInstanceOf(ResponseStatusException.class);
		verifyNoInteractions(connections);
	}

	@Test
	void saveCreatesNewNoteInDziennikFolderNamedByDate() {
		when(notes.findFullByPathLower(anyLong(), anyString())).thenReturn(List.of());
		when(editService.create(any(NoteCreateRequest.class)))
				.thenReturn(detail(11, "---\nmood: 5\ntags: [a]\n---\nDear diary"));

		JournalEntryResponse r = service.save(DAY, req(5, null, "Dear diary", null));

		ArgumentCaptor<NoteCreateRequest> cap = ArgumentCaptor.forClass(NoteCreateRequest.class);
		verify(editService).create(cap.capture());
		assertThat(cap.getValue().folder()).isEqualTo("/Vault/Dziennik");
		assertThat(cap.getValue().name()).isEqualTo("2026-05-04");
		assertThat(cap.getValue().body()).startsWith("---\nmood: 5\n").endsWith("---\nDear diary");
		verify(editService, never()).update(anyLong(), any());
		assertThat(r.noteId()).isEqualTo(11L);
		assertThat(r.rev()).isEqualTo("newrev");
		assertThat(r.mood()).isEqualTo(5);
		assertThat(r.body()).isEqualTo("Dear diary");
	}

	@Test
	void saveUpdatesExistingNoteWithBaseRevAndKeepsUnknownFrontmatterKeys() {
		Note existing = note(9, "/Vault/Dziennik/2026-05-04.md", "---\nmood: 1\nweather: rain\n---\nold");
		when(notes.findFullByPathLower(1L, "/vault/dziennik/2026-05-04.md")).thenReturn(List.of(existing));
		when(editService.update(eq(9L), any(NoteUpdateRequest.class))).thenReturn(detail(9, "---\nmood: 2\nweather: rain\n---\nnew"));

		JournalEntryResponse r = service.save(DAY, req(2, null, "new", "rev9"));

		ArgumentCaptor<NoteUpdateRequest> cap = ArgumentCaptor.forClass(NoteUpdateRequest.class);
		verify(editService).update(eq(9L), cap.capture());
		assertThat(cap.getValue().body()).contains("mood: 2").contains("weather: rain").endsWith("---\nnew");
		assertThat(cap.getValue().baseRev()).isEqualTo("rev9");
		verify(editService, never()).create(any());
		assertThat(r.noteId()).isEqualTo(9L);
	}

	@Test
	void saveWithNoMetadataWritesPlainBodyWithoutFrontmatter() {
		when(notes.findFullByPathLower(anyLong(), anyString())).thenReturn(List.of());
		when(editService.create(any(NoteCreateRequest.class))).thenReturn(detail(1, "just text"));

		service.save(DAY, new JournalEntryRequest(null, null, null, null, "just text", null));

		ArgumentCaptor<NoteCreateRequest> cap = ArgumentCaptor.forClass(NoteCreateRequest.class);
		verify(editService).create(cap.capture());
		assertThat(cap.getValue().body()).isEqualTo("just text");
	}

	// ---- list

	@Test
	void listParsesFiltersAndSortsNewestFirstIgnoringNonEntries() {
		String prefix = "/vault/dziennik/";
		when(notes.findFullUnder(1L, prefix, prefix.length())).thenReturn(List.of(
				note(1, "/Vault/Dziennik/2026-05-01.md", "---\nmood: 3\n---\nfirst day"),
				note(2, "/Vault/Dziennik/2026-05-03.MD", "# Title\n\nthird **day** here"),
				note(3, "/Vault/Dziennik/readme.md", "x"),
				note(4, "/Vault/Dziennik/2026-13-45.md", "x"),
				note(5, "/Vault/Dziennik/sub/2026-05-02.md", "x"),
				note(6, "/Vault/Dziennik/2026-05-02.txt", "x")
		));

		List<JournalListItem> all = service.list(null, null);

		assertThat(all).extracting(JournalListItem::date)
				.containsExactly(LocalDate.of(2026, 5, 3), LocalDate.of(2026, 5, 1));
		assertThat(all.get(0).excerpt()).isEqualTo("Title third day here");
		assertThat(all.get(0).wordCount()).isEqualTo(4);
		assertThat(all.get(1).mood()).isEqualTo(3);
		assertThat(all.get(1).noteId()).isEqualTo(1L);

		assertThat(service.list(LocalDate.of(2026, 5, 2), null)).extracting(JournalListItem::noteId).containsExactly(2L);
		assertThat(service.list(null, LocalDate.of(2026, 5, 2))).extracting(JournalListItem::noteId).containsExactly(1L);
		assertThat(service.list(LocalDate.of(2026, 5, 3), LocalDate.of(2026, 5, 3))).hasSize(1);
		assertThat(service.list(LocalDate.of(2027, 1, 1), null)).isEmpty();
	}

	@Test
	void listWithoutConnectionFallsBackToEmptyRoot() {
		when(connections.findByUserId(1L)).thenReturn(Optional.empty());
		when(notes.findFullUnder(1L, "/dziennik/", 10)).thenReturn(List.of());
		assertThat(service.list(null, null)).isEmpty();
	}

	// ---- excerpt / wordCount

	@Test
	void excerptStripsMarkdownSyntax() {
		assertThat(JournalService.excerpt("## Header\n- [x] done item\n> quote\n[[Note|alias]] and [link](http://x) `code`"))
				.isEqualTo("Header done item quote alias and link code");
		assertThat(JournalService.excerpt("before\n```\nhidden\n```\nafter <!-- c --> ![[img.png]] end"))
				.isEqualTo("before after end");
	}

	@Test
	void excerptTruncatesAt140WithEllipsis() {
		String s = JournalService.excerpt("a".repeat(300));
		assertThat(s).hasSize(141).endsWith("…");
		assertThat(JournalService.excerpt("b".repeat(140))).hasSize(140).doesNotEndWith("…");
	}

	@Test
	void excerptHandlesNullAndBlank() {
		assertThat(JournalService.excerpt(null)).isEmpty();
		assertThat(JournalService.excerpt("   \n\n ")).isEmpty();
	}

	@Test
	void wordCountIgnoresPunctuationOnlyTokens() {
		assertThat(JournalService.wordCount(null)).isZero();
		assertThat(JournalService.wordCount("   ")).isZero();
		assertThat(JournalService.wordCount("one two  three")).isEqualTo(3);
		assertThat(JournalService.wordCount("- — ... zażółć 42")).isEqualTo(2);
	}

	// ---- stats

	@Test
	void statsBuildsThirtyDayMoodSeriesAndStreaks() {
		LocalDate today = LocalDate.now();
		String prefix = "/vault/dziennik/";
		when(notes.findFullUnder(1L, prefix, prefix.length())).thenReturn(List.of(
				note(1, "/Vault/Dziennik/" + today + ".md", "---\nmood: 4\n---\nx"),
				note(2, "/Vault/Dziennik/" + today.minusDays(1) + ".md", "no mood"),
				note(3, "/Vault/Dziennik/" + today.minusDays(5) + ".md", "---\nmood: 2\n---\nx"),
				note(4, "/Vault/Dziennik/" + today.minusDays(100) + ".md", "old")
		));

		JournalStatsResponse s = service.stats();

		assertThat(s.total()).isEqualTo(4);
		assertThat(s.streak()).isEqualTo(2);
		assertThat(s.longestStreak()).isEqualTo(2);
		assertThat(s.moodSeries()).hasSize(JournalService.MOOD_DAYS);
		assertThat(s.moodSeries().get(0).date()).isEqualTo(today.minusDays(29));
		assertThat(s.moodSeries().get(29).date()).isEqualTo(today);
		assertThat(s.moodSeries().get(29).mood()).isEqualTo(4);
		assertThat(s.moodSeries().get(28).mood()).isNull();
		assertThat(s.moodSeries().get(24).mood()).isEqualTo(2);
	}

	@Test
	void statsWithNoEntriesIsAllZero() {
		when(notes.findFullUnder(anyLong(), anyString(), anyInt())).thenReturn(List.of());
		JournalStatsResponse s = service.stats();
		assertThat(s.streak()).isZero();
		assertThat(s.longestStreak()).isZero();
		assertThat(s.total()).isZero();
		assertThat(s.moodSeries()).hasSize(30).allSatisfy(p -> assertThat(p.mood()).isNull());
	}
}

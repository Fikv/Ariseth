package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.TaskRequestDTO;
import fikv.ariseth.dtos.TaskResponse;
import fikv.ariseth.entities.DayPlanner;
import fikv.ariseth.entities.Task;
import fikv.ariseth.entities.TaskCategory;
import fikv.ariseth.entities.TaskPriority;
import fikv.ariseth.entities.TaskStatus;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DayPlannerRepository;
import fikv.ariseth.repositories.NoteLinkRepository;
import fikv.ariseth.repositories.TaskCategoryRepository;
import fikv.ariseth.repositories.TaskRepository;

/** Gaps not covered by TaskServiceTest: create, delete, list, title/date/time rules. */
@ExtendWith(MockitoExtension.class)
class TaskServiceExtraTest {

	@Mock private TaskRepository taskRepository;
	@Mock private DayPlannerRepository dayPlannerRepository;
	@Mock private CurrentUserService currentUserService;
	@Mock private TaskCategoryRepository categoryRepository;
	@Mock private NoteLinkRepository noteLinkRepository;

	@InjectMocks private TaskService service;

	private User user;

	@BeforeEach
	void setUp() {
		user = new User();
		user.setId(1L);
		lenient().when(currentUserService.requireUser()).thenReturn(user);
		lenient().when(taskRepository.save(any(Task.class))).thenAnswer(inv -> {
			Task t = inv.getArgument(0);
			if (t.getId() == null) {
				t.setId(100L);
			}
			return t;
		});
		lenient().when(dayPlannerRepository.save(any(DayPlanner.class))).thenAnswer(inv -> inv.getArgument(0));
	}

	private static TaskRequestDTO create(String title) {
		return new TaskRequestDTO(title, null, null, null, null, null, null, null, null, null);
	}

	private static DayPlanner plan(LocalDate d) {
		DayPlanner p = new DayPlanner();
		p.setPlanDate(d);
		return p;
	}

	private static void assertStatus(Throwable t, HttpStatus s) {
		assertThat(t).isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode()).isEqualTo(s));
	}

	private Task storedTask() {
		Task t = new Task();
		t.setId(42L);
		t.setTitle("old");
		t.setStatus(TaskStatus.TODO);
		t.setPriority(TaskPriority.MEDIUM);
		t.setDayPlan(plan(LocalDate.of(2026, 1, 1)));
		lenient().when(taskRepository.findByIdForUser(42L, 1L)).thenReturn(Optional.of(t));
		return t;
	}

	// ---- create

	@Test
	void createRequiresTitle() {
		assertThatThrownBy(() -> service.create(create(null))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(create("   "))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		verify(taskRepository, never()).save(any());
	}

	@Test
	void createTitleLengthBoundary() {
		assertThatThrownBy(() -> service.create(create("x".repeat(121)))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThat(service.create(create("x".repeat(120))).title()).hasSize(120);
		// length is measured after trimming
		assertThat(service.create(create("  " + "y".repeat(120) + "  ")).title()).hasSize(120);
	}

	@Test
	void createDefaultsToTodayTodoMediumAndCreatesDayPlan() {
		LocalDate today = LocalDate.now();
		when(dayPlannerRepository.findByUserAndPlanDate(user, today)).thenReturn(Optional.empty());

		TaskResponse r = service.create(create("  Buy milk "));

		assertThat(r.title()).isEqualTo("Buy milk");
		assertThat(r.status()).isEqualTo("todo");
		assertThat(r.priority()).isEqualTo("medium");
		assertThat(r.progress()).isZero();
		assertThat(r.dueDate()).isEqualTo(today);
		assertThat(r.categoryId()).isNull();
		ArgumentCaptor<DayPlanner> cap = ArgumentCaptor.forClass(DayPlanner.class);
		verify(dayPlannerRepository).save(cap.capture());
		assertThat(cap.getValue().getUser()).isSameAs(user);
		assertThat(cap.getValue().getPlanDate()).isEqualTo(today);
	}

	@Test
	void createReusesExistingDayPlan() {
		LocalDate d = LocalDate.of(2026, 7, 7);
		DayPlanner existing = plan(d);
		when(dayPlannerRepository.findByUserAndPlanDate(user, d)).thenReturn(Optional.of(existing));

		TaskResponse r = service.create(new TaskRequestDTO("t", null, null, null, null, d, null, null, null, null));

		verify(dayPlannerRepository, never()).save(any());
		assertThat(r.dueDate()).isEqualTo(d);
	}

	@Test
	void createDoneTaskGetsCompletedTimestampAndFullProgress() {
		when(dayPlannerRepository.findByUserAndPlanDate(any(), any())).thenReturn(Optional.of(plan(LocalDate.now())));

		TaskResponse r = service.create(new TaskRequestDTO("t", "  ", "done", "HIGH", " ", null, 3, null, null, null));

		ArgumentCaptor<Task> cap = ArgumentCaptor.forClass(Task.class);
		verify(taskRepository).save(cap.capture());
		assertThat(cap.getValue().getCompletedTimestamp()).isNotNull();
		assertThat(cap.getValue().getDescription()).isNull();
		assertThat(cap.getValue().getTag()).isNull();
		assertThat(r.progress()).isEqualTo(100);
		assertThat(r.priority()).isEqualTo("high");
		assertThat(r.sortOrder()).isEqualTo(3);
	}

	@Test
	void createInProgressIsFiftyPercentWithoutCompletion() {
		when(dayPlannerRepository.findByUserAndPlanDate(any(), any())).thenReturn(Optional.of(plan(LocalDate.now())));
		TaskResponse r = service.create(new TaskRequestDTO("t", null, "in-progress", null, null, null, null, null, null, null));
		assertThat(r.progress()).isEqualTo(50);
		ArgumentCaptor<Task> cap = ArgumentCaptor.forClass(Task.class);
		verify(taskRepository).save(cap.capture());
		assertThat(cap.getValue().getCompletedTimestamp()).isNull();
	}

	@Test
	void createWithUnknownOrForeignCategoryIs400() {
		when(dayPlannerRepository.findByUserAndPlanDate(any(), any())).thenReturn(Optional.of(plan(LocalDate.now())));
		when(categoryRepository.findByIdAndUserId(5L, 1L)).thenReturn(Optional.empty());

		assertThatThrownBy(() -> service.create(new TaskRequestDTO("t", null, null, null, null, null, null, null, null, 5L)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
	}

	@Test
	void createWithZeroCategoryIdMeansNoCategory() {
		when(dayPlannerRepository.findByUserAndPlanDate(any(), any())).thenReturn(Optional.of(plan(LocalDate.now())));
		TaskResponse r = service.create(new TaskRequestDTO("t", null, null, null, null, null, null, null, null, 0L));
		assertThat(r.categoryId()).isNull();
		verify(categoryRepository, never()).findByIdAndUserId(any(), any());
	}

	@Test
	void createWithOwnedCategoryAttachesIt() {
		when(dayPlannerRepository.findByUserAndPlanDate(any(), any())).thenReturn(Optional.of(plan(LocalDate.now())));
		TaskCategory c = new TaskCategory();
		c.setId(5L);
		c.setName("Dom");
		c.setColor("#f59e0b");
		c.setIcon("house");
		when(categoryRepository.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));

		TaskResponse r = service.create(new TaskRequestDTO("t", null, null, null, null, null, null, null, null, 5L));

		assertThat(r.categoryId()).isEqualTo(5L);
		assertThat(r.category().name()).isEqualTo("Dom");
	}

	@Test
	void createKeepsStartAndEndTimes() {
		when(dayPlannerRepository.findByUserAndPlanDate(any(), any())).thenReturn(Optional.of(plan(LocalDate.now())));
		LocalDateTime s = LocalDateTime.of(2026, 1, 1, 9, 0);
		LocalDateTime e = LocalDateTime.of(2026, 1, 1, 10, 0);
		TaskResponse r = service.create(new TaskRequestDTO("t", null, null, null, null, null, null, s, e, null));
		assertThat(r.startsAt()).isEqualTo(s);
		assertThat(r.endsAt()).isEqualTo(e);
	}

	// ---- update

	@Test
	void updateOfMissingTaskIs404() {
		when(taskRepository.findByIdForUser(7L, 1L)).thenReturn(Optional.empty());
		assertThatThrownBy(() -> service.update(7L, create("x"))).satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
	}

	@Test
	void updateRejectsBlankTitleButKeepsTitleWhenNull() {
		Task t = storedTask();
		assertThatThrownBy(() -> service.update(42L, create(" "))).satisfies(x -> assertStatus(x, HttpStatus.BAD_REQUEST));
		service.update(42L, create(null));
		assertThat(t.getTitle()).isEqualTo("old");
	}

	@Test
	void updateBlankDescriptionAndTagClearThem() {
		Task t = storedTask();
		t.setDescription("d");
		t.setTag("tag");
		service.update(42L, new TaskRequestDTO(null, " ", null, null, "", null, null, null, null, null));
		assertThat(t.getDescription()).isNull();
		assertThat(t.getTag()).isNull();
	}

	@Test
	void updateMovesTaskToOtherDayPlanOnlyWhenDateDiffers() {
		Task t = storedTask();
		LocalDate other = LocalDate.of(2026, 2, 2);
		DayPlanner target = plan(other);
		when(dayPlannerRepository.findByUserAndPlanDate(user, other)).thenReturn(Optional.of(target));

		service.update(42L, new TaskRequestDTO(null, null, null, null, null, other, null, null, null, null));
		assertThat(t.getDayPlan()).isSameAs(target);

		service.update(42L, new TaskRequestDTO(null, null, null, null, null, other, null, null, null, null));
		verify(dayPlannerRepository).findByUserAndPlanDate(user, other); // second call: same date, no lookup
	}

	@Test
	void updateTimesMergeWithExistingOnes() {
		Task t = storedTask();
		LocalDateTime s = LocalDateTime.of(2026, 1, 1, 9, 0);
		LocalDateTime e = LocalDateTime.of(2026, 1, 1, 10, 0);
		t.setStartsAt(s);
		t.setEndsAt(e);

		LocalDateTime newEnd = e.plusHours(1);
		service.update(42L, new TaskRequestDTO(null, null, null, null, null, null, null, null, newEnd, null));

		assertThat(t.getStartsAt()).isEqualTo(s);
		assertThat(t.getEndsAt()).isEqualTo(newEnd);
	}

	@Test
	void updateStatusAndPriorityAreApplied() {
		Task t = storedTask();
		service.update(42L, new TaskRequestDTO(null, null, "done", "low", null, null, 5, null, null, null));
		assertThat(t.getStatus()).isEqualTo(TaskStatus.DONE);
		assertThat(t.getPriority()).isEqualTo(TaskPriority.LOW);
		assertThat(t.getSortOrder()).isEqualTo(5);
	}

	@Test
	void updateWithForeignCategoryIs400() {
		storedTask();
		when(categoryRepository.findByIdAndUserId(3L, 1L)).thenReturn(Optional.empty());
		assertThatThrownBy(() -> service.update(42L, new TaskRequestDTO(null, null, null, null, null, null, null, null, null, 3L)))
				.satisfies(x -> assertStatus(x, HttpStatus.BAD_REQUEST));
	}

	@Test
	@Disabled("BUG: unknown status/priority makes TaskStatus/TaskPriority.fromApi throw IllegalArgumentException (HTTP 500) instead of a 400")
	void updateWithInvalidStatusShouldBeBadRequest() {
		storedTask();
		assertThatThrownBy(() -> service.update(42L, new TaskRequestDTO(null, null, "bogus", null, null, null, null, null, null, null)))
				.satisfies(x -> assertStatus(x, HttpStatus.BAD_REQUEST));
	}

	@Test
	@Disabled("BUG: unknown priority makes TaskPriority.fromApi throw IllegalArgumentException (HTTP 500) instead of a 400")
	void createWithInvalidPriorityShouldBeBadRequest() {
		when(dayPlannerRepository.findByUserAndPlanDate(any(), any())).thenReturn(Optional.of(plan(LocalDate.now())));
		assertThatThrownBy(() -> service.create(new TaskRequestDTO("t", null, null, "urgent", null, null, null, null, null, null)))
				.satisfies(x -> assertStatus(x, HttpStatus.BAD_REQUEST));
	}

	@Test
	@Disabled("BUG: update accepts endsAt before startsAt (and create too) without validation")
	void endBeforeStartShouldBeRejected() {
		storedTask();
		LocalDateTime s = LocalDateTime.of(2026, 1, 1, 10, 0);
		assertThatThrownBy(() -> service.update(42L, new TaskRequestDTO(null, null, null, null, null, null, null, s, s.minusHours(2), null)))
				.satisfies(x -> assertStatus(x, HttpStatus.BAD_REQUEST));
	}

	// ---- delete / list / count

	@Test
	void deleteRemovesOwnTaskAndRejectsForeign() {
		Task t = storedTask();
		service.delete(42L);
		verify(taskRepository).delete(t);

		when(taskRepository.findByIdForUser(43L, 1L)).thenReturn(Optional.empty());
		assertThatThrownBy(() -> service.delete(43L)).satisfies(x -> assertStatus(x, HttpStatus.NOT_FOUND));
	}

	@Test
	void listMineAttachesNoteCounts() {
		Task a = storedTask();
		Task b = new Task();
		b.setId(43L);
		b.setTitle("b");
		b.setDayPlan(plan(LocalDate.now()));
		when(taskRepository.findAllForUser(1L)).thenReturn(List.of(a, b));
		when(noteLinkRepository.countPerTask(1L)).thenReturn(List.<Object[]>of(new Object[] {42L, 3L}));

		List<TaskResponse> res = service.listMine();

		assertThat(res).extracting(TaskResponse::noteCount).containsExactly(3L, 0L);
		// null status/priority on an entity fall back to defaults
		assertThat(res.get(1).status()).isEqualTo("todo");
		assertThat(res.get(1).priority()).isEqualTo("medium");
	}

	@Test
	void countOpenCountsEverythingButDone() {
		when(taskRepository.countOpenForUser(1L, TaskStatus.DONE)).thenReturn(4L);
		assertThat(service.countOpenMine()).isEqualTo(4L);
	}
}

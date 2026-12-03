package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDate;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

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

@ExtendWith(MockitoExtension.class)
class TaskServiceTest {

	@Mock private TaskRepository taskRepository;
	@Mock private DayPlannerRepository dayPlannerRepository;
	@Mock private CurrentUserService currentUserService;
	@Mock private TaskCategoryRepository categoryRepository;
	@Mock private NoteLinkRepository noteLinkRepository;

	@InjectMocks private TaskService taskService;

	private User user;
	private Task task;
	private TaskCategory category;

	@BeforeEach
	void setUp() {
		user = new User();
		user.setId(1L);

		DayPlanner plan = new DayPlanner();
		plan.setUser(user);
		plan.setPlanDate(LocalDate.of(2026, 12, 3));

		category = new TaskCategory();
		category.setId(7L);
		category.setUser(user);
		category.setName("Praca");
		category.setColor("#4c8dff");
		category.setIcon("laptop");

		task = new Task();
		task.setId(42L);
		task.setDayPlan(plan);
		task.setTitle("Do thing");
		task.setStatus(TaskStatus.TODO);
		task.setPriority(TaskPriority.MEDIUM);
		task.setCategory(category);
		task.setSortOrder(0);

		when(currentUserService.requireUser()).thenReturn(user);
		when(taskRepository.findByIdForUser(42L, 1L)).thenReturn(Optional.of(task));
		when(taskRepository.save(any(Task.class))).thenAnswer(inv -> inv.getArgument(0));
		when(noteLinkRepository.countForTask(42L)).thenReturn(0L);
	}

	@Test
	void updateKeepsCategoryWhenCategoryIdNull() {
		TaskRequestDTO req = new TaskRequestDTO(null, null, null, null, null, null, null, null, null, null);

		TaskResponse res = taskService.update(42L, req);

		assertThat(res.categoryId()).isEqualTo(7L);
		assertThat(task.getCategory()).isSameAs(category);
	}

	@Test
	void updateClearsCategoryWhenCategoryIdZeroOrNegative() {
		TaskRequestDTO zero = new TaskRequestDTO(null, null, null, null, null, null, null, null, null, 0L);
		TaskResponse cleared = taskService.update(42L, zero);
		assertThat(cleared.categoryId()).isNull();
		assertThat(cleared.category()).isNull();
		assertThat(task.getCategory()).isNull();

		task.setCategory(category);
		TaskRequestDTO negative = new TaskRequestDTO(null, null, null, null, null, null, null, null, null, -1L);
		TaskResponse clearedAgain = taskService.update(42L, negative);
		assertThat(clearedAgain.categoryId()).isNull();
	}

	@Test
	void updateSetsCategoryWhenPositiveId() {
		TaskCategory other = new TaskCategory();
		other.setId(9L);
		other.setUser(user);
		other.setName("Dom");
		other.setColor("#f59e0b");
		other.setIcon("house");
		when(categoryRepository.findByIdAndUserId(9L, 1L)).thenReturn(Optional.of(other));

		TaskRequestDTO req = new TaskRequestDTO(null, null, null, null, null, null, null, null, null, 9L);
		TaskResponse res = taskService.update(42L, req);

		assertThat(res.categoryId()).isEqualTo(9L);
		assertThat(res.category()).isNotNull();
		assertThat(res.category().name()).isEqualTo("Dom");
		assertThat(res.noteCount()).isZero();

		ArgumentCaptor<Task> cap = ArgumentCaptor.forClass(Task.class);
		verify(taskRepository).save(cap.capture());
		assertThat(cap.getValue().getCategory()).isSameAs(other);
	}
}

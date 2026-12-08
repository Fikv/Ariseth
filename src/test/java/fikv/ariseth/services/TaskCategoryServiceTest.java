package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.TaskCategoryRef;
import fikv.ariseth.dtos.TaskCategoryRequest;
import fikv.ariseth.dtos.TaskCategoryResponse;
import fikv.ariseth.entities.TaskCategory;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.TaskCategoryRepository;

@ExtendWith(MockitoExtension.class)
class TaskCategoryServiceTest {

	@Mock private TaskCategoryRepository categories;
	@Mock private CurrentUserService currentUserService;
	@Mock private JdbcTemplate jdbc;

	@InjectMocks private TaskCategoryService service;

	private User user;

	@BeforeEach
	void setUp() {
		user = new User();
		user.setId(1L);
		lenient().when(currentUserService.requireUser()).thenReturn(user);
		lenient().when(categories.saveAndFlush(any(TaskCategory.class))).thenAnswer(inv -> inv.getArgument(0));
	}

	private TaskCategory cat(long id, String name) {
		TaskCategory c = new TaskCategory();
		c.setId(id);
		c.setUser(user);
		c.setName(name);
		c.setColor("#4c8dff");
		c.setIcon("laptop");
		c.setSortOrder(2);
		return c;
	}

	private static TaskCategoryRequest req(String name, String color, String icon, Integer order) {
		return new TaskCategoryRequest(name, color, icon, order);
	}

	private static void assertStatus(Throwable t, HttpStatus s) {
		assertThat(t).isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode()).isEqualTo(s));
	}

	@Test
	void listSeedsSevenDefaultsOnlyWhenEmpty() {
		when(categories.countByUserId(1L)).thenReturn(0L);
		when(categories.countTasksPerCategory(1L)).thenReturn(List.of());
		when(categories.findByUserIdOrderBySortOrderAscIdAsc(1L)).thenReturn(List.of());

		service.listMine();

		verify(jdbc, times(7)).update(org.mockito.ArgumentMatchers.contains("on conflict do nothing"),
				eq(1L), anyString(), anyString(), anyString(), anyInt());
		verify(jdbc).update(anyString(), eq(1L), eq("Praca/Tech"), eq("#4c8dff"), eq("laptop"), eq(0));
	}

	@Test
	void listDoesNotSeedWhenCategoriesExistAndAttachesTaskCounts() {
		when(categories.countByUserId(1L)).thenReturn(2L);
		when(categories.countTasksPerCategory(1L)).thenReturn(List.<Object[]>of(new Object[] {5L, 3L}));
		when(categories.findByUserIdOrderBySortOrderAscIdAsc(1L)).thenReturn(List.of(cat(5, "A"), cat(6, "B")));

		List<TaskCategoryResponse> res = service.listMine();

		verifyNoInteractions(jdbc);
		assertThat(res).extracting(TaskCategoryResponse::taskCount).containsExactly(3L, 0L);
	}

	@Test
	void createRejectsDuplicateCaseInsensitive() {
		when(categories.existsName(1L, "dom")).thenReturn(true);
		assertThatThrownBy(() -> service.create(req("DOM", null, null, null))).satisfies(t -> assertStatus(t, HttpStatus.CONFLICT));
	}

	@Test
	void createMapsConstraintViolationToConflict() {
		when(categories.maxSortOrder(1L)).thenReturn(0);
		when(categories.saveAndFlush(any(TaskCategory.class))).thenThrow(new DataIntegrityViolationException("x"));
		assertThatThrownBy(() -> service.create(req("A", null, null, null))).satisfies(t -> assertStatus(t, HttpStatus.CONFLICT));
	}

	@Test
	void createDefaultsColorSortOrderAndZeroTaskCount() {
		when(categories.maxSortOrder(1L)).thenReturn(4);

		TaskCategoryResponse r = service.create(req(" Nowa ", "", null, null));

		assertThat(r.name()).isEqualTo("Nowa");
		assertThat(r.color()).isEqualTo("#64748b");
		assertThat(r.sortOrder()).isEqualTo(5);
		assertThat(r.taskCount()).isZero();
	}

	@Test
	void createValidatesInput() {
		assertThatThrownBy(() -> service.create(req(null, null, null, null))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req(" ", null, null, null))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("x".repeat(41), null, null, null))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("A", "blue", null, null))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("A", "#ggg", null, null))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("A", null, "UPPER", null))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("A", null, "a".repeat(41), null))).satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		verify(categories, never()).saveAndFlush(any());
	}

	@Test
	void updateOfForeignCategoryIs404() {
		when(categories.findByIdAndUserId(9L, 1L)).thenReturn(Optional.empty());
		assertThatThrownBy(() -> service.update(9L, req("A", null, null, null))).satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
	}

	@Test
	void updateChangesOnlyProvidedFieldsAndReportsTaskCount() {
		TaskCategory c = cat(5, "Dom");
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));
		when(categories.countTasksPerCategory(1L)).thenReturn(List.<Object[]>of(new Object[] {4L, 9L}, new Object[] {5L, 2L}));

		TaskCategoryResponse r = service.update(5L, req(null, "#ffffff", null, 7));

		assertThat(r.name()).isEqualTo("Dom");
		assertThat(r.color()).isEqualTo("#ffffff");
		assertThat(r.icon()).isEqualTo("laptop");
		assertThat(r.sortOrder()).isEqualTo(7);
		assertThat(r.taskCount()).isEqualTo(2L);
	}

	@Test
	void updateBlankIconClearsIcon() {
		TaskCategory c = cat(5, "Dom");
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));
		when(categories.countTasksPerCategory(1L)).thenReturn(List.of());
		service.update(5L, req(null, null, "  ", null));
		assertThat(c.getIcon()).isNull();
	}

	@Test
	void updateRenameConflictIs409() {
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(cat(5, "Dom")));
		when(categories.existsNameExcept(1L, "praca", 5L)).thenReturn(true);
		assertThatThrownBy(() -> service.update(5L, req("Praca", null, null, null))).satisfies(t -> assertStatus(t, HttpStatus.CONFLICT));
	}

	@Test
	void deleteChecksOwnershipThenDeletesAndFlushes() {
		TaskCategory c = cat(5, "Dom");
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));
		service.delete(5L);
		verify(categories).delete(c);
		verify(categories).flush();

		when(categories.findByIdAndUserId(6L, 1L)).thenReturn(Optional.empty());
		assertThatThrownBy(() -> service.delete(6L)).satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
	}

	@Test
	void toRefHandlesNull() {
		assertThat(TaskCategoryService.toRef(null)).isNull();
		TaskCategoryRef ref = TaskCategoryService.toRef(cat(5, "Dom"));
		assertThat(ref.id()).isEqualTo(5L);
		assertThat(ref.name()).isEqualTo("Dom");
		assertThat(ref.icon()).isEqualTo("laptop");
	}
}

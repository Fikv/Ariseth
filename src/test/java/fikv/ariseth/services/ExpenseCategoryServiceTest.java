package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.math.BigDecimal;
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

import fikv.ariseth.dtos.ExpenseCategoryRequest;
import fikv.ariseth.dtos.ExpenseCategoryResponse;
import fikv.ariseth.entities.ExpenseCategory;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.ExpenseCategoryRepository;

@ExtendWith(MockitoExtension.class)
class ExpenseCategoryServiceTest {

	@Mock private ExpenseCategoryRepository categories;
	@Mock private CurrentUserService currentUserService;
	@Mock private JdbcTemplate jdbc;

	@InjectMocks private ExpenseCategoryService service;

	private User user;

	@BeforeEach
	void setUp() {
		user = new User();
		user.setId(1L);
		org.mockito.Mockito.lenient().when(currentUserService.requireUser()).thenReturn(user);
		org.mockito.Mockito.lenient().when(categories.saveAndFlush(any(ExpenseCategory.class)))
				.thenAnswer(inv -> inv.getArgument(0));
	}

	private ExpenseCategory existing(long id, String budget) {
		ExpenseCategory c = new ExpenseCategory();
		c.setId(id);
		c.setUser(user);
		c.setName("Food");
		c.setColor("#112233");
		c.setSortOrder(3);
		c.setMonthlyBudget(budget == null ? null : new BigDecimal(budget));
		return c;
	}

	private static ExpenseCategoryRequest req(String name, String color, String icon, String budget, Integer order) {
		return new ExpenseCategoryRequest(name, color, icon, budget == null ? null : new BigDecimal(budget), order);
	}

	private static void assertStatus(Throwable t, HttpStatus status) {
		assertThat(t).isInstanceOf(ResponseStatusException.class);
		assertThat(((ResponseStatusException) t).getStatusCode()).isEqualTo(status);
	}

	// ---- seeding

	@Test
	void listSeedsSevenDefaultsInOrderWhenUserHasNone() {
		when(categories.countByUserId(1L)).thenReturn(0L);
		when(categories.findByUserIdOrderBySortOrderAscIdAsc(1L)).thenReturn(List.of());

		service.listMine();

		verify(jdbc, times(7)).update(anyString(), eq(1L), anyString(), anyString(), anyString(), anyInt());
		verify(jdbc).update(anyString(), eq(1L), eq("Jedzenie"), eq("#E8A33D"), eq("utensils"), eq(0));
		verify(jdbc).update(anyString(), eq(1L), eq("Inne"), eq("#8A8A90"), eq("circle"), eq(6));
	}

	@Test
	void listDoesNotSeedWhenUserAlreadyHasCategories() {
		when(categories.countByUserId(1L)).thenReturn(2L);
		when(categories.findByUserIdOrderBySortOrderAscIdAsc(1L)).thenReturn(List.of(existing(5, "10")));

		List<ExpenseCategoryResponse> res = service.listMine();

		org.mockito.Mockito.verifyNoInteractions(jdbc);
		assertThat(res).hasSize(1);
		assertThat(res.get(0).monthlyBudget()).isEqualByComparingTo("10.00");
		assertThat(res.get(0).monthlyBudget().scale()).isEqualTo(2);
	}

	@Test
	void seedingSqlIsIdempotentOnConflict() {
		when(categories.countByUserId(1L)).thenReturn(0L);
		when(categories.findByUserIdOrderBySortOrderAscIdAsc(1L)).thenReturn(List.of());
		service.listMine();
		verify(jdbc, times(7)).update(org.mockito.ArgumentMatchers.contains("on conflict do nothing"),
				any(), any(), any(), any(), any());
	}

	private static int anyInt() {
		return org.mockito.ArgumentMatchers.anyInt();
	}

	// ---- create

	@Test
	void createRejectsDuplicateNameCaseInsensitively() {
		when(categories.existsName(1L, "food")).thenReturn(true);

		assertThatThrownBy(() -> service.create(req("  FOOD ", null, null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.CONFLICT));
		verify(categories, never()).saveAndFlush(any());
	}

	@Test
	void createMapsDbUniqueViolationToConflict() {
		when(categories.existsName(1L, "new")).thenReturn(false);
		when(categories.maxSortOrder(1L)).thenReturn(-1);
		when(categories.saveAndFlush(any(ExpenseCategory.class))).thenThrow(new DataIntegrityViolationException("dup"));

		assertThatThrownBy(() -> service.create(req("New", null, null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.CONFLICT));
	}

	@Test
	void createAppliesDefaultColorAndNextSortOrder() {
		when(categories.maxSortOrder(1L)).thenReturn(6);

		ExpenseCategoryResponse r = service.create(req(" Kino ", " ", null, null, null));

		assertThat(r.name()).isEqualTo("Kino");
		assertThat(r.color()).isEqualTo("#8A8A90");
		assertThat(r.icon()).isNull();
		assertThat(r.monthlyBudget()).isNull();
		assertThat(r.sortOrder()).isEqualTo(7);
	}

	@Test
	void createFirstCategoryGetsSortOrderZero() {
		when(categories.maxSortOrder(1L)).thenReturn(-1);
		assertThat(service.create(req("A", null, null, null, null)).sortOrder()).isZero();
	}

	@Test
	void createKeepsExplicitSortOrderAndRoundsBudget() {
		ExpenseCategoryResponse r = service.create(req("A", "#abc", "heart-pulse", "100.555", 2));
		assertThat(r.sortOrder()).isEqualTo(2);
		assertThat(r.monthlyBudget()).isEqualByComparingTo("100.56");
		assertThat(r.icon()).isEqualTo("heart-pulse");
		verify(categories, never()).maxSortOrder(any());
	}

	@Test
	void createValidatesNameColorIconAndBudget() {
		assertThatThrownBy(() -> service.create(req(null, null, null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("   ", null, null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("x".repeat(41), null, null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("A", "red", null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("A", "#12", null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("A", null, "Not Kebab", null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
		assertThatThrownBy(() -> service.create(req("A", null, null, "10000000000", null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
	}

	@Test
	void nameOfExactlyFortyCharsIsAccepted() {
		when(categories.maxSortOrder(1L)).thenReturn(0);
		assertThat(service.create(req("x".repeat(40), null, null, null, null)).name()).hasSize(40);
	}

	// ---- update: budget semantics

	@Test
	void updateWithNullBudgetLeavesBudgetUnchanged() {
		ExpenseCategory c = existing(5, "250");
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));

		ExpenseCategoryResponse r = service.update(5L, req("Food", null, null, null, null));

		assertThat(r.monthlyBudget()).isEqualByComparingTo("250");
		assertThat(c.getMonthlyBudget()).isEqualByComparingTo("250");
	}

	@Test
	void updateWithNegativeBudgetClearsIt() {
		ExpenseCategory c = existing(5, "250");
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));

		ExpenseCategoryResponse r = service.update(5L, req(null, null, null, "-1", null));

		assertThat(r.monthlyBudget()).isNull();
		assertThat(c.getMonthlyBudget()).isNull();
	}

	@Test
	void updateWithZeroBudgetSetsZeroNotClear() {
		ExpenseCategory c = existing(5, "250");
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));

		ExpenseCategoryResponse r = service.update(5L, req(null, null, null, "0", null));

		assertThat(r.monthlyBudget()).isEqualByComparingTo("0");
	}

	@Test
	void updateWithPositiveBudgetSetsRounded() {
		ExpenseCategory c = existing(5, null);
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));

		assertThat(service.update(5L, req(null, null, null, "12.345", null)).monthlyBudget()).isEqualByComparingTo("12.35");
	}

	@Test
	void updateRejectsTooLargeBudget() {
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(existing(5, null)));
		assertThatThrownBy(() -> service.update(5L, req(null, null, null, "9999999999.995", null)))
				.satisfies(t -> assertStatus(t, HttpStatus.BAD_REQUEST));
	}

	@Test
	void updateOtherFieldsOnlyWhenProvided() {
		ExpenseCategory c = existing(5, "1");
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));

		service.update(5L, req(null, "#ffffff", "car", null, 9));

		assertThat(c.getName()).isEqualTo("Food");
		assertThat(c.getColor()).isEqualTo("#ffffff");
		assertThat(c.getIcon()).isEqualTo("car");
		assertThat(c.getSortOrder()).isEqualTo(9);
	}

	@Test
	void updateBlankIconClearsIcon() {
		ExpenseCategory c = existing(5, null);
		c.setIcon("car");
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));
		service.update(5L, req(null, null, " ", null, null));
		assertThat(c.getIcon()).isNull();
	}

	@Test
	void updateRenameToTakenNameIsConflict() {
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(existing(5, null)));
		when(categories.existsNameExcept(1L, "taken", 5L)).thenReturn(true);

		assertThatThrownBy(() -> service.update(5L, req("Taken", null, null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.CONFLICT));
	}

	@Test
	void updateToOwnNameIsAllowed() {
		ExpenseCategory c = existing(5, null);
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));
		when(categories.existsNameExcept(1L, "food", 5L)).thenReturn(false);

		assertThat(service.update(5L, req("Food", null, null, null, null)).name()).isEqualTo("Food");
	}

	// ---- ownership

	@Test
	void updateOfForeignOrMissingCategoryIs404() {
		when(categories.findByIdAndUserId(99L, 1L)).thenReturn(Optional.empty());

		assertThatThrownBy(() -> service.update(99L, req("A", null, null, null, null)))
				.satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
		verify(categories, never()).saveAndFlush(any());
	}

	@Test
	void deleteOfForeignCategoryIs404AndDoesNotDelete() {
		when(categories.findByIdAndUserId(99L, 1L)).thenReturn(Optional.empty());

		assertThatThrownBy(() -> service.delete(99L)).satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
		verify(categories, never()).delete(any());
	}

	@Test
	void deleteRemovesAndFlushes() {
		ExpenseCategory c = existing(5, null);
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));

		service.delete(5L);

		verify(categories).delete(c);
		verify(categories).flush();
	}

	@Test
	void requireMineScopesLookupByUser() {
		ExpenseCategory c = existing(5, null);
		when(categories.findByIdAndUserId(5L, 2L)).thenReturn(Optional.empty());
		when(categories.findByIdAndUserId(5L, 1L)).thenReturn(Optional.of(c));

		assertThat(service.requireMine(5L, 1L)).isSameAs(c);
		assertThatThrownBy(() -> service.requireMine(5L, 2L)).satisfies(t -> assertStatus(t, HttpStatus.NOT_FOUND));
	}
}

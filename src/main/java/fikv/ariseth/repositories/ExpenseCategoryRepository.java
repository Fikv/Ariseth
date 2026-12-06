package fikv.ariseth.repositories;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.ExpenseCategory;

@RepositoryRestResource(exported = false)
public interface ExpenseCategoryRepository extends JpaRepository<ExpenseCategory, Long> {

	List<ExpenseCategory> findByUserIdOrderBySortOrderAscIdAsc(Long userId);

	Optional<ExpenseCategory> findByIdAndUserId(Long id, Long userId);

	long countByUserId(Long userId);

	@Query("select count(c) > 0 from ExpenseCategory c where c.user.id = :userId and lower(c.name) = :nameLower")
	boolean existsName(@Param("userId") Long userId, @Param("nameLower") String nameLower);

	@Query("select count(c) > 0 from ExpenseCategory c where c.user.id = :userId and lower(c.name) = :nameLower and c.id <> :id")
	boolean existsNameExcept(@Param("userId") Long userId, @Param("nameLower") String nameLower, @Param("id") Long id);

	@Query("select coalesce(max(c.sortOrder), -1) from ExpenseCategory c where c.user.id = :userId")
	int maxSortOrder(@Param("userId") Long userId);
}

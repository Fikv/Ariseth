package fikv.ariseth.repositories;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.TaskCategory;

@RepositoryRestResource(exported = false)
public interface TaskCategoryRepository extends JpaRepository<TaskCategory, Long> {

	List<TaskCategory> findByUserIdOrderBySortOrderAscIdAsc(Long userId);

	Optional<TaskCategory> findByIdAndUserId(Long id, Long userId);

	long countByUserId(Long userId);

	@Query("select count(c) > 0 from TaskCategory c where c.user.id = :userId and lower(c.name) = :nameLower")
	boolean existsName(@Param("userId") Long userId, @Param("nameLower") String nameLower);

	@Query("select count(c) > 0 from TaskCategory c where c.user.id = :userId and lower(c.name) = :nameLower and c.id <> :id")
	boolean existsNameExcept(@Param("userId") Long userId, @Param("nameLower") String nameLower, @Param("id") Long id);

	@Query("select coalesce(max(c.sortOrder), -1) from TaskCategory c where c.user.id = :userId")
	int maxSortOrder(@Param("userId") Long userId);

	/** rows of [categoryId, taskCount] */
	@Query("""
		select t.category.id, count(t) from Task t
		where t.dayPlan.user.id = :userId and t.category is not null
		group by t.category.id
		""")
	List<Object[]> countTasksPerCategory(@Param("userId") Long userId);
}

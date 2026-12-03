package fikv.ariseth.repositories;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.Task;

@RepositoryRestResource(exported = false)
public interface TaskRepository extends JpaRepository<Task, Long> {

	@Query("""
		select t from Task t
		join fetch t.dayPlan dp
		left join fetch t.category
		where dp.user.id = :userId
		order by t.sortOrder asc, t.id asc
		""")
	List<Task> findAllForUser(@Param("userId") Long userId);

	@Query("""
		select t from Task t
		join fetch t.dayPlan dp
		where t.id = :id and dp.user.id = :userId
		""")
	Optional<Task> findByIdForUser(@Param("id") Long id, @Param("userId") Long userId);

	@Query("""
		select count(t) from Task t
		join t.dayPlan dp
		where dp.user.id = :userId and t.status <> :done
		""")
	long countOpenForUser(@Param("userId") Long userId, @Param("done") fikv.ariseth.entities.TaskStatus done);
}

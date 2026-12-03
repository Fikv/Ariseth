package fikv.ariseth.repositories;

import java.time.LocalDate;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.NoteLink;

@RepositoryRestResource(exported = false)
public interface NoteLinkRepository extends JpaRepository<NoteLink, Long> {

	@Query("select l.notePath from NoteLink l where l.user.id = :userId and l.task.id = :taskId order by l.createdTimestamp, l.id")
	List<String> findPathsForTask(@Param("userId") Long userId, @Param("taskId") Long taskId);

	@Query("select l.notePath from NoteLink l where l.user.id = :userId and l.planDate = :date order by l.createdTimestamp, l.id")
	List<String> findPathsForDay(@Param("userId") Long userId, @Param("date") LocalDate date);

	@Query("select count(l) > 0 from NoteLink l where l.user.id = :userId and l.task.id = :taskId and l.notePath = :path")
	boolean existsForTask(@Param("userId") Long userId, @Param("taskId") Long taskId, @Param("path") String path);

	@Query("select count(l) > 0 from NoteLink l where l.user.id = :userId and l.planDate = :date and l.notePath = :path")
	boolean existsForDay(@Param("userId") Long userId, @Param("date") LocalDate date, @Param("path") String path);

	@Modifying
	@Query("delete from NoteLink l where l.user.id = :userId and l.task.id = :taskId and l.notePath = :path")
	int deleteForTask(@Param("userId") Long userId, @Param("taskId") Long taskId, @Param("path") String path);

	@Modifying
	@Query("delete from NoteLink l where l.user.id = :userId and l.planDate = :date and l.notePath = :path")
	int deleteForDay(@Param("userId") Long userId, @Param("date") LocalDate date, @Param("path") String path);

	/** rows of [taskId, linkCount] */
	@Query("select l.task.id, count(l) from NoteLink l where l.user.id = :userId and l.task is not null group by l.task.id")
	List<Object[]> countPerTask(@Param("userId") Long userId);

	@Query("select count(l) from NoteLink l where l.task.id = :taskId")
	long countForTask(@Param("taskId") Long taskId);

	/** rows of [planDate, notePath] of manual day links in a range */
	@Query("select l.planDate, l.notePath from NoteLink l where l.user.id = :userId and l.planDate between :from and :to")
	List<Object[]> findDayLinksBetween(@Param("userId") Long userId, @Param("from") LocalDate from, @Param("to") LocalDate to);

	/** every link of one note path (case-insensitive, Dropbox paths are) with its task and day plan */
	@Query("""
		select l from NoteLink l
		left join fetch l.task t
		left join fetch t.dayPlan
		where l.user.id = :userId and lower(l.notePath) = :pathLower
		""")
	List<NoteLink> findAllForPath(@Param("userId") Long userId, @Param("pathLower") String pathLower);
}

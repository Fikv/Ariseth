package fikv.ariseth.repositories;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.FinanceTransaction;

@RepositoryRestResource(exported = false)
public interface FinanceTransactionRepository extends JpaRepository<FinanceTransaction, Long> {

	@Query("""
		select t from FinanceTransaction t left join fetch t.category
		where t.user.id = :userId and t.date >= :from and t.date <= :to
		order by t.date desc, t.id desc
		""")
	List<FinanceTransaction> findInRange(
			@Param("userId") Long userId,
			@Param("from") LocalDate from,
			@Param("to") LocalDate to
	);

	@Query("""
		select t from FinanceTransaction t left join fetch t.category
		where t.id = :id and t.user.id = :userId
		""")
	Optional<FinanceTransaction> findByIdAndUserId(@Param("id") Long id, @Param("userId") Long userId);
}

package simulator

// Avoid a one-person tail while retaining the product's eight-person limit.
func totalCohorts(people int) [][2]int {
	groups := [][2]int{}
	for start := 0; start < people; {
		size := min(8, people-start)
		if people-start == 9 {
			size = 7
		}
		groups = append(groups, [2]int{start, start + size})
		start += size
	}
	return groups
}
